//! Project configuration split over several TOML files.
//!
//! An entry file, usually `spectra.toml`, may name a `profile`, a `pipeline`
//! and any number of `include`d files. Layers apply in this order, later ones
//! winning:
//!
//! 1. built-in defaults;
//! 2. the profile;
//! 3. the project (the entry file);
//! 4. the pipeline;
//! 5. `--set` overrides.
//!
//! Files included by a file belong to its layer. Two files of one layer may not
//! define the same key, so include order never decides a value. Every relative
//! path is relative to the directory of the entry file.

mod resolve;
mod schema;

pub use resolve::{Origin, Resolved, resolve};
pub use schema::{
    Canonical, Conversion, Decoding, Diagnostics, Execution, Input, InputKind, InstrumentEntry,
    Integrity, Merge, Mode, Output, OutputKind, Persist, Project, ProjectInfo, Resources, Role,
};

/// The schema this crate reads.
pub const SCHEMA_VERSION: i64 = 1;

#[derive(Debug, thiserror::Error)]
pub enum ConfigError {
    #[error("cannot read {path}: {error}")]
    Read { path: String, error: std::io::Error },
    #[error("{path}: {message}")]
    Syntax { path: String, message: String },
    #[error("include cycle: {0}")]
    Cycle(String),
    #[error("`{key}` is defined in both {first} and {second}, which belong to the same layer")]
    Conflict {
        key: String,
        first: String,
        second: String,
    },
    #[error("{path}: unsupported schema_version {found}; this build reads {SCHEMA_VERSION}")]
    Version { path: String, found: String },
    #[error("invalid override `{0}`; expected key=value")]
    Override(String),
    #[error("invalid configuration{}: {message}", .origin.as_ref().map(|o| format!(" ({o})")).unwrap_or_default())]
    Invalid {
        message: String,
        origin: Option<String>,
    },
}
