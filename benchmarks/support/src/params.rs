//! Typed experiment parameters.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Value {
    Bool(bool),
    Int(i64),
    Float(f64),
    Text(String),
}

macro_rules! from {
    ($($source:ty => $variant:ident),+) => {$(
        impl From<$source> for Value {
            fn from(value: $source) -> Self {
                Self::$variant(value.into())
            }
        }
    )+};
}
from!(bool => Bool, i64 => Int, i32 => Int, u32 => Int, f64 => Float, &str => Text, String => Text);

impl std::fmt::Display for Value {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Bool(v) => v.fmt(f),
            Self::Int(v) => v.fmt(f),
            Self::Float(v) => v.fmt(f),
            Self::Text(v) => v.fmt(f),
        }
    }
}

/// What a parameter changes. Only `Implementation` values may be optimized.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ParameterKind {
    /// The measurement conditions, such as input size.
    Workload,
    /// How an implementation does the same work, such as a buffer size.
    Implementation,
    /// What is computed. Results with different values are never compared.
    Computation,
}

#[derive(Debug, Clone, Serialize)]
pub struct ParameterSpec {
    pub name: &'static str,
    pub kind: ParameterKind,
    pub default: Value,
    /// Inclusive bounds of a numeric parameter.
    pub range: Option<(f64, f64)>,
    pub choices: &'static [&'static str],
    pub description: &'static str,
}

impl ParameterSpec {
    pub fn integer(
        name: &'static str,
        default: i64,
        range: (i64, i64),
        description: &'static str,
    ) -> Self {
        Self {
            name,
            kind: ParameterKind::Workload,
            default: Value::Int(default),
            range: Some((range.0 as f64, range.1 as f64)),
            choices: &[],
            description,
        }
    }
    pub fn float(
        name: &'static str,
        default: f64,
        range: (f64, f64),
        description: &'static str,
    ) -> Self {
        Self {
            default: Value::Float(default),
            range: Some(range),
            ..Self::integer(name, 0, (0, 0), description)
        }
    }
    pub fn choice(
        name: &'static str,
        choices: &'static [&'static str],
        description: &'static str,
    ) -> Self {
        Self {
            default: Value::Text(choices.first().copied().unwrap_or("").to_owned()),
            range: None,
            choices,
            ..Self::integer(name, 0, (0, 0), description)
        }
    }
    pub fn text(name: &'static str, description: &'static str) -> Self {
        Self::choice(name, &[], description)
    }
    pub fn implementation(mut self) -> Self {
        self.kind = ParameterKind::Implementation;
        self
    }

    fn check(&self, value: &Value) -> Result<Value, String> {
        let number = match (&self.default, value) {
            (Value::Int(_), Value::Int(v)) => *v as f64,
            (Value::Float(_), Value::Int(v)) => return self.check(&Value::Float(*v as f64)),
            (Value::Float(_), Value::Float(v)) => *v,
            (Value::Bool(_), Value::Bool(_)) => return Ok(value.clone()),
            (Value::Text(_), Value::Text(text)) => {
                if self.choices.is_empty() || self.choices.contains(&text.as_str()) {
                    return Ok(value.clone());
                }
                return Err(format!("{} must be one of {:?}", self.name, self.choices));
            }
            _ => return Err(format!("{} has the wrong type: {value}", self.name)),
        };
        match self.range {
            Some((low, high)) if !(low..=high).contains(&number) => {
                Err(format!("{} = {value} is outside {low}..={high}", self.name))
            }
            _ => Ok(value.clone()),
        }
    }
}

/// Resolved parameter values.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Params(pub BTreeMap<String, Value>);

impl Params {
    /// Defaults overridden by each layer in turn. Unknown names are errors.
    pub fn resolve<'a>(
        specs: &[ParameterSpec],
        layers: impl IntoIterator<Item = &'a Params>,
    ) -> Result<Self, String> {
        let mut resolved: BTreeMap<String, Value> = specs
            .iter()
            .map(|spec| (spec.name.to_owned(), spec.default.clone()))
            .collect();
        for layer in layers {
            for (name, value) in &layer.0 {
                let spec = specs
                    .iter()
                    .find(|spec| spec.name == name)
                    .ok_or_else(|| format!("unknown parameter {name}"))?;
                resolved.insert(name.clone(), spec.check(value)?);
            }
        }
        Ok(Self(resolved))
    }

    pub fn with(mut self, name: &str, value: impl Into<Value>) -> Self {
        self.0.insert(name.to_owned(), value.into());
        self
    }

    /// # Panics
    /// If the suite did not declare `name` as an integer.
    pub fn int(&self, name: &str) -> i64 {
        match self.0.get(name) {
            Some(Value::Int(v)) => *v,
            other => panic!("parameter {name} is not an integer: {other:?}"),
        }
    }
    /// # Panics
    /// If the suite did not declare `name` as a number.
    pub fn float(&self, name: &str) -> f64 {
        match self.0.get(name) {
            Some(Value::Float(v)) => *v,
            Some(Value::Int(v)) => *v as f64,
            other => panic!("parameter {name} is not a number: {other:?}"),
        }
    }
    /// # Panics
    /// If the suite did not declare `name` as text.
    pub fn text(&self, name: &str) -> &str {
        match self.0.get(name) {
            Some(Value::Text(v)) => v,
            other => panic!("parameter {name} is not text: {other:?}"),
        }
    }
}
