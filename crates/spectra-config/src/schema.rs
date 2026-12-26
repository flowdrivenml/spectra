//! The typed form of a resolved project. Unknown keys are errors.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use toml::{Table, Value};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Project {
    pub project: ProjectInfo,
    pub execution: Execution,
    pub canonical: Canonical,
    pub merge: Merge,
    pub conversion: Conversion,
    pub integrity: Integrity,
    pub resources: Resources,
    pub persist: Persist,
    pub output: Output,
    pub diagnostics: Diagnostics,
    #[serde(default)]
    pub instruments: BTreeMap<String, InstrumentEntry>,
    #[serde(default)]
    pub decoding: BTreeMap<String, Decoding>,
    #[serde(default)]
    pub inputs: BTreeMap<String, Input>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ProjectInfo {
    pub name: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    /// Forward records between stages in memory.
    Fused,
    /// Persist every stage and read it back for the next.
    Materialized,
    /// Persist the boundaries named in `[persist]` while forwarding in memory.
    Hybrid,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Execution {
    pub mode: Mode,
    pub workers: u32,
    /// Events per output row group.
    pub batch_rows: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Canonical {
    pub profile: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Merge {
    pub implementation: String,
    pub ordering: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Conversion {
    /// Absent: values stay in their source currency.
    pub target_quote: Option<String>,
    pub max_hops: usize,
    pub max_staleness_ns: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Integrity {
    /// How far back in time a source may step and still be reordered.
    pub reorder_window_ns: u64,
    /// `none`; overlapping archives need the historical job commands.
    pub reconciliation: String,
    /// Levels per side a book may hold.
    pub book_depth_limit: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Resources {
    pub max_open_inputs: usize,
    /// Records one source may hold while reordering.
    pub max_reorder_records: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Persist {
    pub normalized: bool,
    pub merged: bool,
    /// Directory for intermediate datasets.
    pub path: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OutputKind {
    Parquet,
    /// Process and report without writing a dataset.
    None,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Output {
    pub kind: OutputKind,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Diagnostics {
    pub report: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct InstrumentEntry {
    pub exchange: String,
    pub id: i64,
    pub symbol: String,
    pub base: String,
    pub quote: String,
    /// `spot`, `perpetual` and so on.
    pub kind: String,
    /// `linear` or `inverse` for derivatives.
    pub contract_kind: Option<String>,
    /// Exact decimal text.
    pub tick_size: String,
    pub lot_size: Option<String>,
    pub contract_value: Option<String>,
    pub contract_value_asset: Option<String>,
}

/// How a source's fields map to canonical values.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Decoding {
    pub timestamp_unit: String,
    pub quantity_unit: String,
    /// Field rules for trades.
    pub rules: Option<Table>,
    /// One rule set per message kind for depth.
    pub depth_rules: Option<Vec<Value>>,
    /// `consecutive`, `monotonic`, `validate_predecessor` or `none`.
    pub sequence_policy: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum InputKind {
    /// CSV trade records.
    Trades,
    /// JSON Lines depth messages.
    Depth,
    /// A dataset written by an earlier run.
    Timeline,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    /// Part of the output timeline.
    #[default]
    Market,
    /// Only prices conversions.
    Reference,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Input {
    pub kind: InputKind,
    /// Read in the order given; one stream.
    pub files: Vec<String>,
    pub instrument: Option<String>,
    pub decoding: Option<String>,
    #[serde(default)]
    pub role: Role,
    /// Breaks equal timestamps; lower goes first. Defaults to name order.
    pub rank: Option<u32>,
    /// Member of a zip or tar.gz archive.
    pub member: Option<String>,
    #[serde(default = "enabled")]
    pub enabled: bool,
}

fn enabled() -> bool {
    true
}

impl Project {
    pub(crate) fn from_table(table: &Table) -> Result<Self, String> {
        Value::Table(table.clone())
            .try_into()
            .map_err(|error: toml::de::Error| error.to_string().trim().to_string())
    }
}
