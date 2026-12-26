//! The small shared vocabulary of Spectra: errors, integrity categories,
//! resource limits and the timestamp unit.

pub mod bounded;
pub mod error;
mod integrity;
pub mod limits;
mod observations;

pub use integrity::IntegrityCategory;
pub use observations::{CATEGORIES as INTEGRITY_CATEGORIES, IntegrityObservationTrace};

/// Unix time in nanoseconds.
pub type TimestampNs = i64;
