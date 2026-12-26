//! Lightweight descriptions; executable code is selected elsewhere.

use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, clap::ValueEnum)]
#[serde(rename_all = "snake_case")]
#[value(rename_all = "snake_case")]
pub enum Category {
    Canonical,
    NumericalDecoder,
    TimestampDecoder,
    QuantityNormalization,
    TradeNormalization,
    DepthNormalization,
    Merge,
    Conversion,
    ReferenceSelection,
}

/// What a component asks of the records it consumes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Capability {
    EventTime,
    PriceView,
    QuantityView,
    AggressorSide,
    SequenceView,
    VisitLevels,
}

/// A semantic contract: what an implementation must mean, whatever its layout.
#[derive(Debug, Clone, Copy, Serialize)]
pub struct ContractDescriptor {
    /// Includes the revision, for example `canonical.trade.v1`.
    pub id: &'static str,
    pub description: &'static str,
    pub guarantees: &'static [(&'static str, &'static str)],
}

#[derive(Debug, Clone, Copy, Serialize)]
pub struct ParameterSpec {
    pub name: &'static str,
    pub description: &'static str,
    pub default: Option<&'static str>,
    /// Inclusive integer range, for parameters that have one.
    pub range: Option<(u64, u64)>,
}

/// `None` in an optional field means unknown or not measured.
#[derive(Debug, Clone, Copy, Serialize)]
pub struct ComponentDescriptor {
    pub id: &'static str,
    pub contract: &'static str,
    pub version: &'static str,
    pub category: Category,
    pub description: &'static str,
    /// Canonical profiles this implementation runs with; empty if it does not
    /// depend on the representation.
    pub profiles: &'static [&'static str],
    pub requires: &'static [Capability],
    pub parameters: &'static [ParameterSpec],
    pub numerics: Option<&'static str>,
    pub determinism: Option<&'static str>,
    pub execution_modes: &'static [&'static str],
    pub conformance: Option<&'static str>,
    pub benchmark: Option<&'static str>,
}
