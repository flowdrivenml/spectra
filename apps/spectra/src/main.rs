//! `spectra`: the offline executable.

mod commands;

// Fixtures of the command unit tests.
#[cfg(test)]
#[path = "../../../crates/spectra-historical/tests/support/conversion_fixture.rs"]
mod conversion_fixture;

#[cfg(test)]
#[allow(dead_code)]
#[path = "../../../crates/spectra-historical/tests/convert/support/depth_fixture.rs"]
mod depth_fixture;

#[cfg(test)]
#[allow(dead_code)]
#[path = "../../../crates/spectra-historical/tests/convert/support/market.rs"]
mod market;

use std::{ffi::OsString, process::ExitCode};

const USAGE: &str = "Usage: spectra <COMMAND> [OPTIONS]

Commands:
  run          Run the pipeline configured by spectra.toml
  validate     Check a project without reading data
  plan         Show what a run would do
  config       Resolve, validate or explain the configuration
  normalize    Normalize source archives (job protocol)
  merge        Merge normalized datasets (job protocol)
  convert      Convert a merged dataset into a quote currency (job protocol)
  components   Inspect and validate computational components

`spectra <COMMAND> --help` describes a command.";

fn main() -> ExitCode {
    let mut arguments = std::env::args_os().skip(1);
    let command = arguments.next();
    let rest: Vec<OsString> = arguments.collect();
    match command.as_ref().and_then(|c| c.to_str()) {
        Some(name @ ("run" | "validate" | "plan" | "config")) => {
            commands::project::run(std::iter::once(OsString::from(name)).chain(rest).collect())
        }
        Some("normalize") => commands::normalize::run(rest),
        Some("merge") => commands::merge::run(rest),
        Some("convert") => commands::convert::run(rest),
        Some("components") => commands::components::run(rest),
        Some("help" | "--help" | "-h") => {
            println!("{USAGE}");
            ExitCode::SUCCESS
        }
        other => {
            match other {
                Some(name) => eprintln!("unknown command '{name}'\n\n{USAGE}"),
                None => eprintln!("{USAGE}"),
            }
            ExitCode::from(2)
        }
    }
}
