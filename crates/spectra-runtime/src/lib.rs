//! Runs a resolved project: decode, normalize, merge, convert and publish, in
//! one process.
//!
//! Every mode processes events one at a time in the same order and produces the
//! same output rows. The modes differ only in what is written on the way:
//!
//! - `fused` writes the output only;
//! - `materialized` writes each stage and reads it back for the next;
//! - `hybrid` forwards in memory and also writes the boundaries in `[persist]`.
//!
//! Execution is sequential. The historical job engine, which reconciles
//! overlapping archives, checkpoints and records coverage evidence, is a
//! separate path (`spectra normalize|merge|convert --job`).

mod engine;
mod plan;
mod sources;
mod timeline;

pub use engine::{Phase, Report, StreamReport, execute};
pub use plan::{Plan, plan};
pub use timeline::{Manifest, TIMELINE_SCHEMA_VERSION, read_manifest};

#[derive(Debug, thiserror::Error)]
pub enum RunError {
    /// The configuration cannot be run; nothing was read or written.
    #[error("{}", .0.join("\n"))]
    Plan(Vec<String>),
    #[error("{0}")]
    Data(String),
    #[error(transparent)]
    Pipeline(#[from] spectra_pipeline::PipelineError),
}

fn data(context: impl std::fmt::Display, error: impl std::fmt::Display) -> RunError {
    RunError::Data(format!("{context}: {error}"))
}

/// Lowercase hexadecimal of a digest.
fn hex(digest: impl AsRef<[u8]>) -> String {
    digest
        .as_ref()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}
