use serde::{Deserialize, Serialize};
use serde_json::Value;
use spectra_instruments::QuantityEncoding;
use spectra_numerics::TimestampEncoding;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TargetSchema {
    Trade,
    Depth,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct NormalizationConfig {
    pub timestamp_encoding: TimestampEncoding,
    pub quantity_encoding: QuantityEncoding,
    pub target_schema: TargetSchema,
    pub rules: Value,
}
