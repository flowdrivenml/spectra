//! Baseline for both portable cases and the opt-in recording.
use std::path::{Path, PathBuf};

use spectra_historical::job::ConvertJob;
use spectra_historical::job::load_convert_job;

pub fn canonical_path() -> PathBuf {
    Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../.."))
        .join("crates/spectra-historical/tests/fixtures/convert.json")
}

pub fn canonical_job() -> ConvertJob {
    let path = canonical_path();
    load_convert_job(&path).unwrap_or_else(|error| panic!("{}: {error}", path.display()))
}
