//! Command line tests of the `spectra` executable.
#![allow(dead_code)]
mod cli_contract;
#[path = "../../../../crates/spectra-historical/tests/support/mod.rs"]
mod support;

/// A stage subcommand of the built executable.
fn stage(name: &str) -> std::process::Command {
    let mut command = std::process::Command::new(env!("CARGO_BIN_EXE_spectra"));
    command.arg(name);
    command
}
