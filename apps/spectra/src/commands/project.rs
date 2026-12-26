//! `run`, `validate`, `plan` and `config`: the configured pipeline.

use std::{ffi::OsString, path::PathBuf, process::ExitCode, time::Instant};

use clap::{Args, Parser, Subcommand};
use serde::Serialize;
use spectra_config::Resolved;

#[derive(Parser)]
#[command(name = "spectra", disable_help_subcommand = true)]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Args)]
struct Project {
    /// The project's entry file.
    #[arg(long, default_value = "spectra.toml")]
    config: PathBuf,
    /// Override a setting, such as `execution.mode=materialized`.
    #[arg(long = "set", value_name = "KEY=VALUE")]
    overrides: Vec<String>,
    /// Print JSON.
    #[arg(long)]
    json: bool,
}

#[derive(Subcommand)]
enum Command {
    /// Run the configured pipeline.
    Run(Project),
    /// Check the configuration, inputs and dependencies without reading data.
    Validate(Project),
    /// Show what a run would do.
    Plan(Project),
    /// Inspect the resolved configuration.
    Config {
        #[command(subcommand)]
        command: ConfigCommand,
    },
}

#[derive(Subcommand)]
enum ConfigCommand {
    /// Print the effective configuration.
    Resolve(Project),
    /// Check the files and types only.
    Validate(Project),
    /// Show a setting, or every setting below a key, and where it came from.
    Explain {
        #[command(flatten)]
        project: Project,
        key: String,
    },
}

#[derive(Serialize)]
struct Setting {
    key: String,
    value: toml::Value,
    origin: String,
}

fn resolve(project: &Project) -> Result<Resolved, String> {
    spectra_config::resolve(&project.config, &project.overrides).map_err(|e| e.to_string())
}

fn json(value: &impl Serialize) -> Result<(), String> {
    println!(
        "{}",
        serde_json::to_string_pretty(value).map_err(|e| e.to_string())?
    );
    Ok(())
}

fn settings(resolved: &Resolved, keys: &[&str]) -> Vec<Setting> {
    keys.iter()
        .flat_map(|key| resolved.explain(key))
        .map(|(key, value, origin)| Setting {
            key,
            value,
            origin: origin.to_string(),
        })
        .collect()
}

fn print_settings(settings: &[Setting]) {
    for setting in settings {
        println!(
            "{} = {}    # {}",
            setting.key, setting.value, setting.origin
        );
    }
}

fn print_plan(plan: &spectra_runtime::Plan) {
    println!(
        "mode {}, profile {}, {} merge, {} order",
        plan.mode, plan.profile, plan.merge, plan.ordering
    );
    println!("streams by rank: {}", plan.streams.join(", "));
    for (index, stage) in plan.stages.iter().enumerate() {
        println!("  {}. {stage}", index + 1);
    }
    println!(
        "event passes: {}; events buffered at most: {} (book state not included)",
        plan.passes, plan.max_buffered_events
    );
    for dataset in &plan.datasets {
        println!("writes {}", dataset.display());
    }
    for note in &plan.notes {
        println!("note: {note}");
    }
}

fn execute(command: Command) -> Result<(), String> {
    match command {
        Command::Run(project) => {
            let resolved = resolve(&project)?;
            let plan = spectra_runtime::plan(&resolved).map_err(|e| e.to_string())?;
            let start = Instant::now();
            let report = spectra_runtime::execute(&resolved, &plan).map_err(|e| e.to_string())?;
            let elapsed = start.elapsed();
            if project.json {
                return json(&report);
            }
            if resolved.project.diagnostics.report {
                for note in &plan.notes {
                    println!("note: {note}");
                }
                println!(
                    "{} events, {} rows in {:.3}s ({} mode)",
                    report.events,
                    report.rows,
                    elapsed.as_secs_f64(),
                    report.mode
                );
                for (reason, count) in &report.unavailable {
                    println!("{count} valuations unavailable: {reason}");
                }
                for phase in &report.phases {
                    let seconds = phase.nanoseconds.map(|n| n as f64 / 1e9);
                    println!("phase {}: {:.3}s", phase.name, seconds.unwrap_or_default());
                }
                for dataset in &report.datasets {
                    println!("wrote {}", dataset.display());
                }
            }
            Ok(())
        }
        Command::Validate(project) => {
            let resolved = resolve(&project)?;
            spectra_runtime::plan(&resolved).map_err(|e| e.to_string())?;
            if project.json {
                return json(&serde_json::json!({ "valid": true }));
            }
            println!("valid");
            Ok(())
        }
        Command::Plan(project) => {
            let resolved = resolve(&project)?;
            let plan = spectra_runtime::plan(&resolved).map_err(|e| e.to_string())?;
            let selected = settings(
                &resolved,
                &[
                    "canonical",
                    "merge",
                    "conversion",
                    "execution",
                    "integrity",
                    "persist",
                ],
            );
            if project.json {
                return json(&serde_json::json!({ "plan": plan, "settings": selected }));
            }
            print_plan(&plan);
            println!();
            print_settings(&selected);
            Ok(())
        }
        Command::Config { command } => match command {
            ConfigCommand::Resolve(project) => {
                let resolved = resolve(&project)?;
                if project.json {
                    return json(&resolved.table);
                }
                print!("{}", resolved.to_toml());
                Ok(())
            }
            ConfigCommand::Validate(project) => {
                resolve(&project)?;
                if project.json {
                    return json(&serde_json::json!({ "valid": true }));
                }
                println!("valid");
                Ok(())
            }
            ConfigCommand::Explain { project, key } => {
                let found = settings(&resolve(&project)?, &[&key]);
                if found.is_empty() {
                    return Err(format!("`{key}` is not set and has no default"));
                }
                if project.json {
                    return json(&found);
                }
                print_settings(&found);
                Ok(())
            }
        },
    }
}

/// `arguments` start with the command name.
pub fn run(arguments: Vec<OsString>) -> ExitCode {
    let cli = match Cli::try_parse_from(std::iter::once(OsString::from("spectra")).chain(arguments))
    {
        Ok(cli) => cli,
        Err(error) => error.exit(),
    };
    match execute(cli.command) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("error: {error}");
            ExitCode::FAILURE
        }
    }
}
