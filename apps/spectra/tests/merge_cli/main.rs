//! Command line tests of the `spectra` executable.
#![allow(dead_code)]
#[path = "../../../../crates/spectra-historical/tests/merge/support/batches.rs"]
mod batches;
mod merge_executor;
mod merge_job;
#[path = "../../../../crates/spectra-historical/tests/merge/support/job.rs"]
mod merge_test_job;
#[path = "../../../../crates/spectra-historical/tests/merge/support/publication.rs"]
mod publication;

/// A stage subcommand of the built executable.
fn stage(name: &str) -> std::process::Command {
    let mut command = std::process::Command::new(env!("CARGO_BIN_EXE_spectra"));
    command.arg(name);
    command
}
