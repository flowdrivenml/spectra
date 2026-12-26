use std::{
    collections::BTreeMap,
    fmt,
    path::{Path, PathBuf},
};

use toml::{Table, Value};

use crate::{ConfigError, Project, SCHEMA_VERSION};

/// Where an effective value came from.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Origin {
    /// `default`, `profile`, `project`, `pipeline` or `override`.
    pub layer: &'static str,
    /// The file, relative to the project root; empty for defaults and overrides.
    pub file: String,
}

impl fmt::Display for Origin {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self.file.as_str() {
            "" => f.write_str(self.layer),
            file => write!(f, "{} file {file}", self.layer),
        }
    }
}

/// The effective configuration and the origin of every value.
#[derive(Debug, Clone)]
pub struct Resolved {
    /// Directory of the entry file.
    pub root: PathBuf,
    pub table: Table,
    /// Keyed by dotted path; only leaves (scalars and arrays).
    pub origins: BTreeMap<String, Origin>,
    pub project: Project,
}

impl Resolved {
    /// A relative path resolved against the project root.
    pub fn path(&self, path: impl AsRef<Path>) -> PathBuf {
        self.root.join(path)
    }

    /// The values at or below `key`, each with its origin.
    pub fn explain(&self, key: &str) -> Vec<(String, Value, Origin)> {
        let prefix = format!("{key}.");
        self.origins
            .iter()
            .filter(|(name, _)| *name == key || name.starts_with(&prefix))
            .filter_map(|(name, origin)| {
                Some((
                    name.clone(),
                    lookup(&self.table, name)?.clone(),
                    origin.clone(),
                ))
            })
            .collect()
    }

    /// The effective configuration as TOML. Equal text means equal settings.
    pub fn to_toml(&self) -> String {
        toml::to_string(&self.table).expect("a table parsed from TOML serializes")
    }
}

fn lookup<'a>(table: &'a Table, key: &str) -> Option<&'a Value> {
    let mut parts = key.split('.');
    let mut value = table.get(parts.next()?)?;
    for part in parts {
        value = value.as_table()?.get(part)?;
    }
    Some(value)
}

/// Keys whose values are directives rather than settings.
const DIRECTIVES: [&str; 4] = ["schema_version", "include", "profile", "pipeline"];

const DEFAULTS: &str = r#"
[project]
name = "spectra"
[execution]
mode = "fused"
workers = 1
batch_rows = 8192
[canonical]
profile = "decimal"
[merge]
implementation = "binary_heap"
ordering = "chronological"
[conversion]
max_hops = 2
max_staleness_ns = 60000000000
[integrity]
reorder_window_ns = 0
reconciliation = "none"
[resources]
max_open_inputs = 64
max_reorder_records = 100000
[persist]
normalized = false
merged = false
path = "results/intermediate"
[output]
kind = "parquet"
path = "results/output"
[diagnostics]
report = true
"#;

type Leaves = BTreeMap<String, (Value, Origin)>;

struct Loader {
    root: PathBuf,
}

impl Loader {
    fn name(&self, path: &Path) -> String {
        path.strip_prefix(&self.root)
            .unwrap_or(path)
            .display()
            .to_string()
    }

    fn read(&self, path: &Path) -> Result<Table, ConfigError> {
        let text = std::fs::read_to_string(path).map_err(|error| ConfigError::Read {
            path: self.name(path),
            error,
        })?;
        let table: Table = text
            .parse()
            .map_err(|error: toml::de::Error| ConfigError::Syntax {
                path: self.name(path),
                message: error.to_string(),
            })?;
        if let Some(version) = table.get("schema_version")
            && version.as_integer() != Some(SCHEMA_VERSION)
        {
            return Err(ConfigError::Version {
                path: self.name(path),
                found: version.to_string(),
            });
        }
        Ok(table)
    }

    /// Add `path` and everything it includes to one layer.
    fn collect(
        &self,
        path: &Path,
        layer: &'static str,
        stack: &mut Vec<PathBuf>,
        leaves: &mut Leaves,
    ) -> Result<Table, ConfigError> {
        let canonical = path.canonicalize().map_err(|error| ConfigError::Read {
            path: self.name(path),
            error,
        })?;
        if stack.contains(&canonical) {
            let chain: Vec<String> = stack
                .iter()
                .chain([&canonical])
                .map(|p| self.name(p))
                .collect();
            return Err(ConfigError::Cycle(chain.join(" -> ")));
        }
        let table = self.read(&canonical)?;
        stack.push(canonical.clone());
        if stack.len() > 1 {
            for key in ["profile", "pipeline"] {
                if table.contains_key(key) {
                    return Err(ConfigError::Syntax {
                        path: self.name(path),
                        message: format!("`{key}` may only appear in the entry file"),
                    });
                }
            }
        }
        if let Some(include) = table.get("include") {
            let files = include
                .as_array()
                .and_then(|a| a.iter().map(Value::as_str).collect::<Option<Vec<_>>>())
                .ok_or_else(|| ConfigError::Syntax {
                    path: self.name(path),
                    message: "include must be a list of file names".into(),
                })?;
            for file in files {
                self.collect(&self.root.join(file), layer, stack, leaves)?;
            }
        }
        stack.pop();
        let origin = Origin {
            layer,
            file: self.name(&canonical),
        };
        for (key, value) in &table {
            if !DIRECTIVES.contains(&key.as_str()) {
                flatten(key, value, &origin, leaves)?;
            }
        }
        Ok(table)
    }
}

fn conflict(key: &str, first: &Origin, second: &Origin) -> ConfigError {
    ConfigError::Conflict {
        key: key.into(),
        first: first.to_string(),
        second: second.to_string(),
    }
}

fn flatten(
    key: &str,
    value: &Value,
    origin: &Origin,
    leaves: &mut Leaves,
) -> Result<(), ConfigError> {
    if let Value::Table(table) = value {
        for (name, value) in table {
            flatten(&format!("{key}.{name}"), value, origin, leaves)?;
        }
        return Ok(());
    }
    if let Some(first) = overlapping(leaves, key) {
        return Err(conflict(key, &leaves[&first].1, origin));
    }
    leaves.insert(key.into(), (value.clone(), origin.clone()));
    Ok(())
}

/// An existing leaf that `key` would redefine: itself, a parent or a child.
fn overlapping(leaves: &Leaves, key: &str) -> Option<String> {
    let mut prefix = String::new();
    for part in key.split('.') {
        if !prefix.is_empty() {
            prefix.push('.');
        }
        prefix.push_str(part);
        if leaves.contains_key(&prefix) {
            return Some(prefix);
        }
    }
    let below = format!("{key}.");
    leaves
        .range(below.clone()..)
        .next()
        .filter(|(name, _)| name.starts_with(&below))
        .map(|(name, _)| name.clone())
}

/// A later layer replaces earlier values.
fn apply(effective: &mut Leaves, layer: Leaves) {
    for (key, value) in layer {
        while let Some(existing) = overlapping(effective, &key) {
            effective.remove(&existing);
        }
        effective.insert(key, value);
    }
}

fn insert(table: &mut Table, key: &str, value: Value) {
    match key.split_once('.') {
        None => {
            table.insert(key.into(), value);
        }
        Some((head, rest)) => {
            let child = table
                .entry(head)
                .or_insert_with(|| Value::Table(Table::new()));
            if let Value::Table(child) = child {
                insert(child, rest, value);
            }
        }
    }
}

/// Resolve the project whose entry file is `entry`.
///
/// `overrides` are `key=value` strings; the value is read as TOML, or as a
/// plain string when it is not valid TOML.
pub fn resolve(entry: &Path, overrides: &[String]) -> Result<Resolved, ConfigError> {
    let entry = entry.canonicalize().map_err(|error| ConfigError::Read {
        path: entry.display().to_string(),
        error,
    })?;
    let loader = Loader {
        root: entry.parent().expect("a file has a parent").to_path_buf(),
    };
    let mut project = Leaves::new();
    let top = loader.collect(&entry, "project", &mut Vec::new(), &mut project)?;
    if !top.contains_key("schema_version") {
        return Err(ConfigError::Version {
            path: loader.name(&entry),
            found: "none".into(),
        });
    }

    let mut effective = Leaves::new();
    let defaults = Origin {
        layer: "default",
        file: String::new(),
    };
    for (key, value) in &DEFAULTS.parse::<Table>().expect("valid defaults") {
        flatten(key, value, &defaults, &mut effective)?;
    }
    let referenced = |key: &str| -> Result<Option<PathBuf>, ConfigError> {
        top.get(key)
            .map(|value| {
                value
                    .as_str()
                    .map(|file| loader.root.join(file))
                    .ok_or_else(|| ConfigError::Syntax {
                        path: loader.name(&entry),
                        message: format!("`{key}` must be a file name"),
                    })
            })
            .transpose()
    };
    if let Some(path) = referenced("profile")? {
        let mut layer = Leaves::new();
        loader.collect(&path, "profile", &mut Vec::new(), &mut layer)?;
        apply(&mut effective, layer);
    }
    apply(&mut effective, project);
    if let Some(path) = referenced("pipeline")? {
        let mut layer = Leaves::new();
        loader.collect(&path, "pipeline", &mut Vec::new(), &mut layer)?;
        apply(&mut effective, layer);
    }
    let mut layer = Leaves::new();
    for text in overrides {
        let (key, raw) = text
            .split_once('=')
            .filter(|(key, _)| !key.trim().is_empty())
            .ok_or_else(|| ConfigError::Override(text.clone()))?;
        let value = format!("v = {raw}")
            .parse::<Table>()
            .ok()
            .and_then(|mut t| t.remove("v"))
            .unwrap_or_else(|| Value::String(raw.to_string()));
        let origin = Origin {
            layer: "override",
            file: String::new(),
        };
        flatten(key.trim(), &value, &origin, &mut layer)?;
    }
    apply(&mut effective, layer);

    let mut table = Table::new();
    for (key, (value, _)) in &effective {
        insert(&mut table, key, value.clone());
    }
    let origins: BTreeMap<String, Origin> = effective
        .into_iter()
        .map(|(key, (_, origin))| (key, origin))
        .collect();
    let project = Project::from_table(&table).map_err(|message| {
        // Point at the file that supplied the offending key, when it is named.
        let origin = message
            .split('`')
            .nth(1)
            .and_then(|field| {
                origins
                    .iter()
                    .find(|(key, _)| *key == field || key.ends_with(&format!(".{field}")))
            })
            .map(|(key, origin)| format!("`{key}` from {origin}"));
        ConfigError::Invalid { message, origin }
    })?;
    Ok(Resolved {
        root: loader.root,
        table,
        origins,
        project,
    })
}
