//! Inspect the compiled components and validate a selection.

use std::{ffi::OsString, path::PathBuf, process::ExitCode};

use clap::{Parser, Subcommand, ValueEnum};
use spectra_registry::Category;
use spectra_registry::ComponentConfig;
use spectra_registry::Registry;
use spectra_registry::RegistryError;

#[derive(Parser)]
#[command(
    name = "spectra components",
    about = "Inspect Spectra's computational components"
)]
struct Cli {
    #[arg(long, value_enum, global = true, default_value = "text")]
    format: Format,
    #[command(subcommand)]
    command: Command,
}

#[derive(Clone, Copy, ValueEnum)]
enum Format {
    Text,
    Json,
}

#[derive(Subcommand)]
enum Command {
    /// Registered components.
    List {
        #[arg(long, value_enum)]
        category: Option<Category>,
    },
    /// One component and its contract.
    Show { id: String },
    /// Canonical representation profiles.
    Representations,
    /// Check a component configuration.
    Validate {
        #[arg(long)]
        config: PathBuf,
    },
    /// Show what a configuration resolves to.
    Plan {
        #[arg(long)]
        config: PathBuf,
    },
}

fn execute(cli: Cli) -> Result<String, Box<dyn std::error::Error>> {
    let registry = Registry::builtin()?;
    let json = matches!(cli.format, Format::Json);
    let list = |category: Option<Category>| -> Result<String, serde_json::Error> {
        let components: Vec<_> = registry
            .components()
            .filter(|component| category.is_none_or(|wanted| component.category == wanted))
            .collect();
        if json {
            return serde_json::to_string_pretty(&components);
        }
        Ok(components
            .iter()
            .map(|c| format!("{:<28} {:<36} {}", c.id, c.contract, c.description))
            .collect::<Vec<_>>()
            .join("\n"))
    };
    Ok(match cli.command {
        Command::List { category } => list(category)?,
        Command::Representations => list(Some(Category::Canonical))?,
        Command::Show { id } => {
            let component = registry.get(&id)?;
            let contract = registry
                .contracts()
                .find(|contract| contract.id == component.contract);
            let value = serde_json::json!({ "component": component, "contract": contract });
            serde_json::to_string_pretty(&value)?
        }
        Command::Validate { config } => {
            load(&config)?.plan(&registry)?.prepare()?;
            if json {
                r#"{"status":"valid"}"#.to_owned()
            } else {
                "valid".to_owned()
            }
        }
        Command::Plan { config } => {
            let plan = load(&config)?.plan(&registry)?;
            serde_json::to_string_pretty(&plan)?
        }
    })
}

fn load(path: &PathBuf) -> Result<ComponentConfig, Box<dyn std::error::Error>> {
    let text = std::fs::read_to_string(path)
        .map_err(|error| RegistryError::Invalid(format!("{}: {error}", path.display())))?;
    Ok(ComponentConfig::parse(&text)?)
}

pub fn run(arguments: Vec<OsString>) -> ExitCode {
    let cli =
        Cli::parse_from(std::iter::once(OsString::from("spectra components")).chain(arguments));
    match execute(cli) {
        Ok(text) => {
            println!("{text}");
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}
