//! Command line tests of the `spectra` executable.
#![allow(dead_code)]
mod arrow_comparison;
#[path = "../../../../crates/spectra-historical/tests/support/conversion_fixture.rs"]
mod conversion_fixture;
#[path = "../../../../crates/spectra-historical/tests/convert/support/depth_fixture.rs"]
mod depth_fixture;
#[path = "../../../../crates/spectra-historical/tests/convert/support/market.rs"]
mod market;
mod portable;

/// A stage subcommand of the built executable.
fn stage(name: &str) -> std::process::Command {
    let mut command = std::process::Command::new(env!("CARGO_BIN_EXE_spectra"));
    command.arg(name);
    command
}
