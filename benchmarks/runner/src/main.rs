//! `spectra-bench`: run one reproducible trial and print it as JSON.

use std::{path::PathBuf, process::ExitCode};

use clap::{Args, Parser, Subcommand, ValueEnum};
use spectra_bench::{
    all,
    trial::{self, Request, SCHEMA_VERSION},
};
use spectra_bench_support::{Params, Value};

#[cfg(feature = "count-allocations")]
#[global_allocator]
static ALLOCATOR: spectra_bench_support::measure::CountingAllocator =
    spectra_bench_support::measure::CountingAllocator;

#[derive(Parser)]
#[command(
    name = "spectra-bench",
    about = "Run Spectra's correctness and benchmark suites"
)]
struct Cli {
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
    /// Available suites.
    List {
        #[arg(long, value_enum, default_value = "text")]
        format: Format,
        #[arg(long)]
        include_test_only: bool,
    },
    /// One suite as JSON.
    Describe { suite: String },
    /// Check a request without running it.
    Validate {
        #[command(flatten)]
        target: Target,
    },
    /// Check correctness only.
    Verify {
        #[command(flatten)]
        target: Target,
    },
    /// Check correctness, then measure.
    Run {
        #[command(flatten)]
        target: Target,
    },
}

#[derive(Args)]
struct Target {
    /// A JSON trial request; `-` reads standard input.
    #[arg(long, conflicts_with = "suite")]
    request: Option<PathBuf>,
    #[arg(long)]
    suite: Option<String>,
    /// Defaults to the reference.
    #[arg(long)]
    implementation: Option<String>,
    #[arg(long)]
    workload: Option<String>,
    /// An external workload manifest.
    #[arg(long)]
    manifest: Option<PathBuf>,
    /// `name=value`, repeatable.
    #[arg(long = "set")]
    set: Vec<String>,
    #[arg(long)]
    seed: Option<u64>,
    #[arg(long, default_value_t = 2)]
    warmup: u32,
    #[arg(long, default_value_t = 10)]
    iterations: u32,
}

fn value(text: &str) -> Value {
    text.parse::<i64>()
        .map(Value::Int)
        .or_else(|_| text.parse::<f64>().map(Value::Float))
        .or_else(|_| text.parse::<bool>().map(Value::Bool))
        .unwrap_or_else(|_| Value::Text(text.to_owned()))
}

fn request(target: Target) -> Result<Vec<Request>, String> {
    let read = |path: &PathBuf| {
        let text = if path.as_os_str() == "-" {
            std::io::read_to_string(std::io::stdin())
        } else {
            std::fs::read_to_string(path)
        };
        text.map_err(|e| format!("cannot read {}: {e}", path.display()))
    };
    if let Some(path) = &target.request {
        return serde_json::from_str(&read(path)?)
            .map(|request| vec![request])
            .map_err(|e| format!("invalid trial request: {e}"));
    }
    let suite = target.suite.ok_or("give --request or --suite")?;
    let mut parameters = Params::default();
    for assignment in &target.set {
        let (name, text) = assignment
            .split_once('=')
            .ok_or_else(|| format!("--set expects name=value, got {assignment}"))?;
        parameters.0.insert(name.to_owned(), value(text));
    }
    let info = all()?.get(&suite)?.info();
    let implementations = match target.implementation {
        Some(one) => vec![one],
        None => info
            .implementations
            .iter()
            .map(|&id| id.to_owned())
            .collect(),
    };
    let manifest = target.manifest.as_ref().map(read).transpose()?;
    // Without a named workload, use the suite's first.
    let workload = target.workload.or_else(|| {
        manifest
            .is_none()
            .then(|| info.workloads.first().map(|w| w.id.clone()))
            .flatten()
    });
    Ok(implementations
        .into_iter()
        .map(|implementation| Request {
            schema_version: SCHEMA_VERSION,
            trial_id: None,
            suite: suite.clone(),
            implementation,
            workload: workload.clone(),
            manifest: manifest.clone(),
            parameters: parameters.clone(),
            seed: target.seed,
            warmup: target.warmup,
            iterations: target.iterations,
        })
        .collect())
}

fn run(cli: Cli) -> Result<bool, String> {
    let suites = all()?;
    let (target, measure) = match cli.command {
        Command::List {
            format,
            include_test_only,
        } => {
            let infos: Vec<_> = suites
                .iter()
                .map(|suite| suite.info())
                .filter(|info| include_test_only || !info.test_only)
                .collect();
            match format {
                Format::Json => println!(
                    "{}",
                    serde_json::to_string_pretty(&infos).map_err(|e| e.to_string())?
                ),
                Format::Text => {
                    for info in infos {
                        println!("{:<30} {}", info.id, info.implementations.join(", "));
                    }
                }
            }
            return Ok(true);
        }
        Command::Describe { suite } => {
            let info = suites.get(&suite)?.info();
            println!(
                "{}",
                serde_json::to_string_pretty(&info).map_err(|e| e.to_string())?
            );
            return Ok(true);
        }
        Command::Validate { target } => {
            for request in request(target)? {
                trial::validate(&suites, &request)?;
            }
            println!("valid");
            return Ok(true);
        }
        Command::Verify { target } => (target, false),
        Command::Run { target } => (target, true),
    };
    let single = target.request.is_some() || target.implementation.is_some();
    let records: Vec<_> = request(target)?
        .iter()
        .map(|request| trial::execute(&suites, request, measure))
        .collect();
    let verified = records.iter().all(|r| r["status"] == "verified");
    let output = if single {
        records[0].clone()
    } else {
        records.into()
    };
    println!("{output}");
    Ok(verified)
}

fn main() -> ExitCode {
    // Panics in candidates are captured into the result record.
    match run(Cli::parse()) {
        Ok(true) => ExitCode::SUCCESS,
        Ok(false) => ExitCode::from(2),
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}
