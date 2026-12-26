//! Validates every dependency of a run before any input is read.

use std::{collections::BTreeSet, path::PathBuf};

use serde::Serialize;
use serde_json::json;
use spectra_book::SequencePolicy;
use spectra_canonical_v1::{Exchange, NumericContext, StreamContext};
use spectra_config::{Decoding, Input, InputKind, InstrumentEntry, Mode, Resolved, Role};
use spectra_instruments::InstrumentSpec;
use spectra_normalize::schema::{NormalizationConfig, TargetSchema};
use spectra_pipeline::ConversionRequest;
use toml::Value as TomlValue;

use crate::{RunError, timeline};

/// What a run will do.
#[derive(Debug, Clone, Serialize)]
pub struct Plan {
    pub mode: &'static str,
    pub profile: &'static str,
    pub merge: &'static str,
    pub ordering: &'static str,
    /// Stages in order.
    pub stages: Vec<String>,
    /// Stream identifiers in merge-rank order.
    pub streams: Vec<String>,
    /// Datasets the run publishes, intermediates first.
    pub datasets: Vec<PathBuf>,
    /// Upper bound on events held in memory at once, excluding book state.
    pub max_buffered_events: u64,
    /// How often each event is processed or read back.
    pub passes: u32,
    /// Settings that have no effect, and limits worth knowing.
    pub notes: Vec<String>,

    #[serde(skip)]
    pub(crate) prepared: Vec<Stream>,
    #[serde(skip)]
    pub(crate) conversion: Option<ConversionRequest>,
    #[serde(skip)]
    pub(crate) normalized: Option<PathBuf>,
    #[serde(skip)]
    pub(crate) merged: Option<PathBuf>,
    #[serde(skip)]
    pub(crate) output: Option<PathBuf>,
}

/// One stream in merge-rank order.
#[derive(Debug, Clone)]
pub(crate) struct Stream {
    pub context: StreamContext,
    pub reference: bool,
    pub source: Source,
}

#[derive(Debug, Clone)]
pub(crate) enum Source {
    Trades {
        files: Vec<PathBuf>,
        member: Option<String>,
        config: NormalizationConfig,
    },
    Depth {
        files: Vec<PathBuf>,
        member: Option<String>,
        configs: Vec<NormalizationConfig>,
        policy: SequencePolicy,
    },
    /// One stream of an existing dataset.
    Timeline { dataset: PathBuf, stream: String },
}

fn parsed<T: serde::de::DeserializeOwned>(value: &str, what: &str) -> Result<T, String> {
    serde_json::from_value(json!(value)).map_err(|_| format!("{what}: unknown value `{value}`"))
}

fn decimal(text: &str, what: &str) -> Result<rust_decimal::Decimal, String> {
    rust_decimal::Decimal::from_str_exact(text)
        .map_err(|error| format!("{what}: `{text}` is not an exact decimal ({error})"))
}

pub(crate) fn context(
    stream_id: &str,
    entry: &InstrumentEntry,
    unit: &str,
) -> Result<StreamContext, String> {
    let optional =
        |value: &Option<String>, what: &str| value.as_deref().map(|v| decimal(v, what)).transpose();
    Ok(StreamContext {
        exchange: Exchange::from_code(&entry.exchange)
            .ok_or_else(|| format!("{stream_id}: invalid exchange `{}`", entry.exchange))?,
        instrument_id: entry.id,
        symbol: entry.symbol.clone(),
        stream_id: stream_id.to_string(),
        base_currency: entry.base.clone(),
        quote_currency: entry.quote.clone(),
        numeric: NumericContext {
            spec: InstrumentSpec {
                instrument_kind: parsed(&entry.kind, "instrument kind")?,
                contract_kind: entry
                    .contract_kind
                    .as_deref()
                    .map(|kind| parsed(kind, "contract kind"))
                    .transpose()?,
                tick_size: decimal(&entry.tick_size, "tick_size")?,
                contract_value: optional(&entry.contract_value, "contract_value")?,
                contract_value_asset: entry.contract_value_asset.clone(),
            },
            revision: 1,
            unit: parsed(unit, "quantity_unit")?,
            lot_size: optional(&entry.lot_size, "lot_size")?,
            effective: None,
        },
    })
}

fn source(
    name: &str,
    input: &Input,
    decoding: &Decoding,
    files: Vec<PathBuf>,
) -> Result<Source, String> {
    let config = |target_schema, rules: &TomlValue| {
        Ok::<_, String>(NormalizationConfig {
            timestamp_encoding: parsed(&decoding.timestamp_unit, "timestamp_unit")?,
            quantity_encoding: parsed(&decoding.quantity_unit, "quantity_unit")?,
            target_schema,
            rules: serde_json::to_value(rules).map_err(|e| format!("{name}: rules: {e}"))?,
        })
    };
    let member = input.member.clone();
    match input.kind {
        InputKind::Trades => {
            let rules = decoding
                .rules
                .clone()
                .ok_or_else(|| format!("{name}: trade decoding needs `rules`"))?;
            Ok(Source::Trades {
                files,
                member,
                config: config(TargetSchema::Trade, &TomlValue::Table(rules))?,
            })
        }
        InputKind::Depth => {
            let rules = decoding
                .depth_rules
                .as_ref()
                .filter(|r| !r.is_empty())
                .ok_or_else(|| format!("{name}: depth decoding needs `depth_rules`"))?;
            let policy = decoding.sequence_policy.as_deref().unwrap_or("consecutive");
            Ok(Source::Depth {
                files,
                member,
                configs: rules
                    .iter()
                    .map(|r| config(TargetSchema::Depth, r))
                    .collect::<Result<_, _>>()?,
                policy: match policy {
                    "consecutive" => SequencePolicy::Consecutive,
                    "ranged" => SequencePolicy::Ranged,
                    "unsequenced" => SequencePolicy::Unsequenced,
                    other => return Err(format!("{name}: unknown sequence_policy `{other}`")),
                },
            })
        }
        InputKind::Timeline => unreachable!("handled by the caller"),
    }
}

/// Check a project and describe its execution. Every problem found is reported.
pub fn plan(project: &Resolved) -> Result<Plan, RunError> {
    let config = &project.project;
    let mut errors = Vec::new();
    let mut notes = Vec::new();

    let profile = match config.canonical.profile.as_str() {
        "decimal" => "decimal",
        "compact_integer" => "compact_integer",
        other => {
            errors.push(format!(
                "canonical.profile `{other}` is not compiled; use decimal or compact_integer"
            ));
            "decimal"
        }
    };
    let merge = match config.merge.implementation.as_str() {
        "binary_heap" => "binary_heap",
        "linear_scan" => "linear_scan",
        other => {
            errors.push(format!(
                "merge.implementation `{other}` is not compiled; use binary_heap or linear_scan"
            ));
            "binary_heap"
        }
    };
    if config.merge.ordering != "chronological" {
        errors.push(format!(
            "merge.ordering `{}` is not available here; only chronological is. Causal replay needs \
             availability times, which these sources do not carry",
            config.merge.ordering
        ));
    }
    if config.integrity.reconciliation != "none" {
        errors.push(
            "integrity.reconciliation needs lookahead over every overlapping archive and scratch \
             storage; use the job commands (`spectra normalize --job`)"
                .into(),
        );
    }
    if config.integrity.book_depth_limit.is_some() {
        errors.push(
            "integrity.book_depth_limit is not enforced by this engine; remove it or use the job \
             commands"
                .into(),
        );
    }
    if config.execution.batch_rows == 0 || config.execution.workers == 0 {
        errors.push("execution.batch_rows and execution.workers must be at least 1".into());
    }
    if config.execution.workers > 1 {
        notes.push("execution.workers has no effect: this engine is sequential".into());
    }

    let conversion = config
        .conversion
        .target_quote
        .clone()
        .map(|target_quote| ConversionRequest {
            target_quote,
            max_hops: config.conversion.max_hops,
            max_staleness_ns: config.conversion.max_staleness_ns,
        });

    // Named ranks first, then name order.
    let mut inputs: Vec<(&String, &Input)> = config.inputs.iter().collect();
    inputs.sort_by_key(|(name, input)| (input.rank.unwrap_or(u32::MAX), name.as_str()));

    let mut prepared = Vec::new();
    let mut used = BTreeSet::new();
    for (name, input) in inputs {
        if !input.enabled {
            notes.push(format!("input `{name}` is disabled"));
            continue;
        }
        if input.role == Role::Reference && conversion.is_none() {
            notes.push(format!(
                "input `{name}` only prices conversions and no target_quote is set; it is not read"
            ));
            continue;
        }
        let files: Vec<PathBuf> = input.files.iter().map(|f| project.path(f)).collect();
        if files.is_empty() {
            errors.push(format!("input `{name}` lists no files"));
            continue;
        }
        for file in &files {
            if !file.exists() {
                errors.push(format!("input `{name}`: {} does not exist", file.display()));
            }
        }
        if input.kind == InputKind::Timeline {
            for dataset in &files {
                match timeline::read_manifest(dataset) {
                    Ok(manifest) => {
                        for stream in manifest.streams {
                            match stream.context() {
                                Ok(context) => prepared.push(Stream {
                                    context,
                                    reference: stream.reference || input.role == Role::Reference,
                                    source: Source::Timeline {
                                        dataset: dataset.clone(),
                                        stream: stream.stream_id,
                                    },
                                }),
                                Err(error) => errors.push(error),
                            }
                        }
                    }
                    Err(error) => errors.push(format!("input `{name}`: {error}")),
                }
            }
            continue;
        }
        let (Some(instrument), Some(decoding)) = (&input.instrument, &input.decoding) else {
            errors.push(format!("input `{name}` needs `instrument` and `decoding`"));
            continue;
        };
        used.insert(format!("instruments.{instrument}"));
        used.insert(format!("decoding.{decoding}"));
        let (Some(entry), Some(rules)) = (
            config.instruments.get(instrument),
            config.decoding.get(decoding),
        ) else {
            errors.push(format!(
                "input `{name}` refers to an undefined instrument `{instrument}` or decoding \
                 `{decoding}`"
            ));
            continue;
        };
        match context(name, entry, &rules.quantity_unit)
            .and_then(|context| Ok((context, source(name, input, rules, files)?)))
        {
            Ok((context, source)) => {
                if profile == "compact_integer" && context.numeric.lot_size.is_none() {
                    errors.push(format!(
                        "instruments.{instrument}.lot_size is required by the compact_integer profile"
                    ));
                }
                prepared.push(Stream {
                    context,
                    reference: input.role == Role::Reference,
                    source,
                });
            }
            Err(error) => errors.push(error),
        }
    }
    for name in config
        .instruments
        .keys()
        .map(|n| format!("instruments.{n}"))
        .chain(config.decoding.keys().map(|n| format!("decoding.{n}")))
    {
        if !used.contains(&name) {
            notes.push(format!("{name} is not used by any read input"));
        }
    }
    let mut names = BTreeSet::new();
    for stream in &prepared {
        if !names.insert(&stream.context.stream_id) {
            errors.push(format!(
                "stream `{}` appears twice; rename the input",
                stream.context.stream_id
            ));
        }
    }
    if !prepared.iter().any(|s| !s.reference) {
        errors.push("no enabled market input".into());
    }
    if prepared.len() > config.resources.max_open_inputs {
        errors.push(format!(
            "{} streams exceed resources.max_open_inputs = {}",
            prepared.len(),
            config.resources.max_open_inputs
        ));
    }
    if let Some(request) = &conversion
        && !prepared.iter().any(|s| s.reference)
        && prepared
            .iter()
            .any(|s| s.context.quote_currency != request.target_quote)
    {
        errors.push(format!(
            "conversion to {} needs at least one input with role = \"reference\"",
            request.target_quote
        ));
    }

    let mode = config.execution.mode;
    let persist_dir = project.path(&config.persist.path);
    let materialized = mode == Mode::Materialized;
    if mode != Mode::Hybrid && (config.persist.normalized || config.persist.merged) {
        notes.push("[persist] applies to hybrid mode only".into());
    }
    if mode == Mode::Hybrid && !(config.persist.normalized || config.persist.merged) {
        errors.push("hybrid mode needs persist.normalized or persist.merged".into());
    }
    let normalized = (materialized || (mode == Mode::Hybrid && config.persist.normalized))
        .then(|| persist_dir.join("normalized"));
    // Without conversion the merged timeline is the output itself.
    let merged = ((materialized && conversion.is_some())
        || (mode == Mode::Hybrid && config.persist.merged))
        .then(|| persist_dir.join("merged"));
    let output = (config.output.kind == spectra_config::OutputKind::Parquet)
        .then(|| project.path(&config.output.path));

    let mut datasets = Vec::new();
    if let Some(dir) = &normalized {
        datasets.extend(prepared.iter().map(|s| dir.join(&s.context.stream_id)));
    }
    datasets.extend(merged.clone());
    datasets.extend(output.clone());
    for (index, dataset) in datasets.iter().enumerate() {
        if dataset.exists() {
            errors.push(format!(
                "{} already exists; datasets are never overwritten",
                dataset.display()
            ));
        }
        if datasets[..index]
            .iter()
            .any(|other| dataset.starts_with(other) || other.starts_with(dataset))
        {
            errors.push(format!(
                "{} overlaps another dataset of this run",
                dataset.display()
            ));
        }
    }
    if !errors.is_empty() {
        return Err(RunError::Plan(errors));
    }

    let reorder = if config.integrity.reorder_window_ns > 0 {
        config.resources.max_reorder_records as u64
    } else {
        0
    };
    let shared = prepared
        .iter()
        .filter(|s| matches!(s.source, Source::Timeline { .. }))
        .count();
    if shared > 1 {
        notes.push("a dataset with several streams is read once per stream".into());
    }
    let mut stages = vec!["decode and normalize".to_string()];
    if normalized.is_some() {
        stages.push("write normalized datasets".into());
    }
    stages.push(match prepared.len() {
        1 => "merge (single stream, pass-through)".into(),
        n => format!("merge {n} streams"),
    });
    if merged.is_some() {
        stages.push("write merged dataset".into());
    }
    if let Some(request) = &conversion {
        stages.push(format!("convert to {}", request.target_quote));
    }
    stages.push(match output {
        Some(_) => "write output dataset".into(),
        None => "report only".into(),
    });
    Ok(Plan {
        mode: match mode {
            Mode::Fused => "fused",
            Mode::Materialized => "materialized",
            Mode::Hybrid => "hybrid",
        },
        profile,
        merge,
        ordering: "chronological",
        stages,
        streams: prepared
            .iter()
            .map(|s| s.context.stream_id.clone())
            .collect(),
        datasets,
        max_buffered_events: prepared.len() as u64 * (reorder + 1)
            + config.execution.batch_rows as u64,
        passes: match (materialized, conversion.is_some()) {
            (false, _) => 1,
            (true, false) => 2,
            (true, true) => 3,
        },
        notes,
        prepared,
        conversion,
        normalized,
        merged,
        output,
    })
}
