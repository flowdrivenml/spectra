use serde::{Deserialize, Serialize};

/// The unit a source quantity is expressed in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum QuantityEncoding {
    Base,
    Quote,
    Contracts,
}
