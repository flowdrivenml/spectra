use serde::{Deserialize, Serialize};

/// The kinds of integrity violation that are counted.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IntegrityCategory {
    ParseFailure,
    InvalidRecord,
    SequenceGap,
    TimestampRegression,
    MissingSnapshot,
    InvalidBook,
    TransformationFailure,
}
