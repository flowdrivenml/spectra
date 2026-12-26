use spectra_historical::job::load_merge_job;
use spectra_historical::merge::execute_unified_merge_job;
use spectra_historical::merge::resolve_merge_inputs;
use std::{
    env,
    ffi::OsString,
    fs,
    path::{Path, PathBuf},
    process::ExitCode,
    time::Instant,
};

// -----------------------------------------------------------------------------
// CLI arguments
// -----------------------------------------------------------------------------

struct CliArgs {
    job: PathBuf,
    validate: bool,
    registered_inputs: bool,
    result_file: Option<PathBuf>,
    project_root: Option<PathBuf>,
    config: PathBuf,
    config_origin: Option<PathBuf>,
}

fn parse_args(mut args: std::vec::IntoIter<String>) -> Result<CliArgs, String> {
    let mut job = None;
    let mut validate = false;
    let mut registered_inputs = false;
    let mut result_file = None;
    let mut project_root = None;
    let mut config_origin = None;
    let mut config = PathBuf::from(spectra_historical::runtime::config::DEFAULT_MERGE_CONFIG);

    while let Some(argument) = args.next() {
        match argument.as_str() {
            "--runtime-schema" => {
                if job.is_some() || args.len() != 0 {
                    return Err("--runtime-schema takes no arguments".to_owned());
                }
                println!(
                    "{}",
                    spectra_historical::runtime::config::merge_runtime_schema()
                );
                std::process::exit(0);
            }
            "--runtime-settings" => {
                use spectra_historical::runtime::config::load_merge_runtime_settings;
                if job.is_some() || args.len() != 1 {
                    return Err(
                        "--runtime-settings requires exactly one runtime TOML path".to_owned()
                    );
                }
                let path = PathBuf::from(args.next().ok_or("missing runtime TOML path")?);
                let root = env::current_dir().map_err(|e| e.to_string())?;
                let config =
                    load_merge_runtime_settings(&path, &root).map_err(|e| e.to_string())?;
                println!(
                    "{}",
                    serde_json::to_string(&config).map_err(|e| e.to_string())?
                );
                std::process::exit(0);
            }
            "--validate-dataset" => {
                use spectra_historical::merge::validate_committed_merge;
                if job.is_some() || !(1..=2).contains(&args.len()) {
                    return Err("--validate-dataset requires exactly one directory".to_owned());
                }
                let root = PathBuf::from(args.next().ok_or("missing dataset directory")?);
                if let Some(flag) = args.next() {
                    if flag != "--registration-evidence" {
                        return Err("Expected --registration-evidence".into());
                    }
                    let evidence = spectra_historical::merge::registration_evidence(&root)
                        .map_err(|error| error.to_string())?;
                    println!("{evidence}");
                    std::process::exit(0);
                }
                validate_committed_merge(&root).map_err(|error| error.to_string())?;
                println!("{{\"kind\":\"merge_dataset_validation\",\"status\":\"valid\"}}");
                std::process::exit(0);
            }
            "--registered-inputs" => registered_inputs = true,
            "--job" | "--validate-job" => {
                if job.is_some() {
                    return Err("Choose exactly one of --job and --validate-job".to_owned());
                }
                validate = argument == "--validate-job";
                job = Some(PathBuf::from(args.next().ok_or("missing value for --job")?));
            }
            "--tui" => {
                return Err("the terminal dashboard is not included in this build".to_owned());
            }
            "--result-file" => {
                result_file = Some(PathBuf::from(
                    args.next().ok_or("missing value for --result-file")?,
                ));
            }
            "--config" => {
                config = PathBuf::from(args.next().ok_or("missing value for --config")?);
            }
            "--config-origin" => {
                config_origin = Some(PathBuf::from(
                    args.next().ok_or("missing value for --config-origin")?,
                ));
            }
            "--project-root" => {
                project_root = Some(PathBuf::from(
                    args.next().ok_or("missing value for --project-root")?,
                ));
            }

            "--help" | "-h" => {
                println!(
                    "Usage: spectra merge [--validate-job <PATH> | --validate-dataset <DIR> [--registration-evidence] | --runtime-settings <PATH> | --runtime-schema] or \
                     --job <PATH> \
                     [--registered-inputs] [--project-root <PATH>] [--config <PATH>] [--result-file <PATH>]",
                );

                std::process::exit(0);
            }

            unknown => {
                return Err(format!("unknown argument: {unknown}"));
            }
        }
    }

    if config_origin.is_some() && result_file.is_none() {
        return Err("--config-origin requires --result-file".to_owned());
    }
    if validate && result_file.is_some() {
        return Err("--result-file requires --job".to_owned());
    }
    let job = job.ok_or("missing required argument --job")?;

    Ok(CliArgs {
        job,
        validate,
        registered_inputs,
        result_file,
        project_root,
        config,
        config_origin,
    })
}

// -----------------------------------------------------------------------------
// Output size
// -----------------------------------------------------------------------------

fn directory_size(path: &Path) -> Result<u64, String> {
    let mut total = 0_u64;

    for entry in fs::read_dir(path).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;

        let metadata = entry.metadata().map_err(|error| error.to_string())?;

        if metadata.is_dir() {
            total = total
                .checked_add(directory_size(&entry.path())?)
                .ok_or("output size overflow")?;
        } else if metadata.is_file() {
            total = total
                .checked_add(metadata.len())
                .ok_or("output size overflow")?;
        }
    }

    Ok(total)
}

struct MergeCliResult {
    job_id: u64,
    mode: &'static str,

    dataset_path: PathBuf,
    manifest_path: PathBuf,

    partitions_completed: usize,

    events_written: u64,
    trade_events: Option<u64>,
    depth_events: Option<u64>,

    files_written: u64,
    skipped_initializations: u64,
}

// -----------------------------------------------------------------------------
// Execution
// -----------------------------------------------------------------------------

fn execute_job(args: CliArgs) -> Result<serde_json::Value, String> {
    let invocation = env::current_dir().map_err(|error| error.to_string())?;
    let project_root =
        spectra_historical::workspace::resolve(args.project_root.as_deref(), &invocation)
            .map_err(|error| format!("invalid project root: {error}"))?;

    let job_path = if args.job.is_absolute() {
        args.job
    } else {
        project_root.join(args.job)
    };

    use spectra_historical::runtime::config::load_merge_runtime_settings;
    use spectra_historical::runtime::config::resolve_path;
    let document = load_merge_job(&job_path).map_err(|error| error.to_string())?;
    let config = resolve_path(&project_root, &args.config);
    let runtime =
        load_merge_runtime_settings(&config, &project_root).map_err(|error| error.to_string())?;
    let job = document
        .with_runtime(runtime)
        .map_err(|error| error.to_string())?;
    if args.registered_inputs {
        spectra_historical::merge::admit_registered_inputs(&job).map_err(|e| e.to_string())?;
    }
    if args.validate {
        use spectra_historical::merge::MergeCommitPaths;
        use spectra_historical::merge::resolve_ranked_merge_streams;
        let resolved = resolve_merge_inputs(&job, &project_root).map_err(|e| e.to_string())?;
        resolve_ranked_merge_streams(&resolved, &project_root, job.submission.as_ref())
            .map_err(|e| e.to_string())?;
        if job.timeline_ordering() == spectra_historical::job::MergeTimelineOrdering::Causal {
            spectra_historical::merge::validate_causal_depth_selection(&resolved)
                .map_err(|error| error.to_string())?;
        }
        let output = MergeCommitPaths::new(&job.output.dataset_path, job.job_id)
            .map_err(|e| e.to_string())?;
        for path in [output.dataset_path, output.staging_path] {
            if path.exists() || path.is_symlink() {
                return Err(format!(
                    "merge destination already exists: {}",
                    path.display()
                ));
            }
        }
        println!("{{\"kind\":\"merge_job_validation\",\"status\":\"valid\"}}");
        return Ok(serde_json::json!({"status":"valid"}));
    }
    if args.config_origin.is_some() {
        return Err("--config-origin requires --tui".into());
    }
    println!();
    println!("{}", "=".repeat(80));
    println!("SPECTRA — PARALLEL MERGE");
    println!("{}", "=".repeat(80));

    println!("Job ID          : {}", job.job_id);
    println!(
        "Selected files  : {}",
        job.submission.as_ref().map_or(0, |job| job.inputs.len())
    );
    println!("Publications    : {}", job.inputs.len());
    println!("Workers         : {}", job.resources.workers);

    println!("Timeline order  : {:?}", job.timeline_ordering());
    if job.timeline_ordering() == spectra_historical::job::MergeTimelineOrdering::Causal {
        println!(
            "Logical merge   : forward replay, followed by sequence-partitioned materialization"
        );
    } else {
        println!(
            "Partitions      : {}",
            job.resources.workers * job.partitioning.partitions_per_worker
        );
    }

    println!(
        "Time range      : [{} , {})",
        job.time_range.start_ns, job.time_range.end_ns
    );

    println!("Memory budget   : {} MiB", job.resources.memory_limit_mb);

    println!("Open-file budget: {}", job.resources.max_open_files);

    println!("Output          : {}", job.output.dataset_path.display());

    println!("{}", "-".repeat(80));

    // -------------------------------------------------------------------------
    // Execute merge
    // -------------------------------------------------------------------------

    let start = Instant::now();

    // -------------------------------------------------------------------------
    let merged =
        execute_unified_merge_job(&job, &project_root).map_err(|error| error.to_string())?;
    use spectra_historical::merge::UnifiedMergeMode;
    let result = MergeCliResult {
        job_id: merged.job_id,
        mode: match merged.mode {
            UnifiedMergeMode::Trades => "trades",
            UnifiedMergeMode::Depth => "depth",
            UnifiedMergeMode::Combined => "combined",
        },
        dataset_path: merged.dataset_path,
        manifest_path: merged.manifest_path,
        partitions_completed: merged.partitions_completed,
        events_written: merged.events_written,
        trade_events: Some(merged.trade_events),
        depth_events: Some(merged.depth_events),
        files_written: merged.files_written,
        skipped_initializations: merged.skipped_initializations,
    };

    let elapsed = start.elapsed().as_secs_f64();

    // -------------------------------------------------------------------------
    // Collect output metrics
    // -------------------------------------------------------------------------

    let output_bytes = directory_size(&result.dataset_path)?;

    let throughput = if elapsed > 0.0 {
        result.events_written as f64 / elapsed
    } else {
        0.0
    };

    // -------------------------------------------------------------------------
    // Summary
    // -------------------------------------------------------------------------

    println!();
    println!("{}", "=".repeat(80));
    println!("SPECTRA — MERGE SUMMARY");
    println!("{}", "=".repeat(80));

    println!("Job ID          : {}", result.job_id);
    println!("Mode            : {}", result.mode);
    println!("Partitions      : {}", result.partitions_completed);

    println!("Merged events   : {}", result.events_written);
    if let Some(trades) = result.trade_events {
        println!("Trade events    : {trades}");
    }

    if let Some(depth) = result.depth_events {
        println!("Depth events    : {depth}");
    }

    println!("Parquet files   : {}", result.files_written);

    println!("Skipped snapshots: {}", result.skipped_initializations);

    println!("Elapsed time    : {:.3} s", elapsed);
    println!("Throughput      : {:.0} events/s", throughput);

    println!(
        "Output size     : {:.2} MiB",
        output_bytes as f64 / 1024.0 / 1024.0
    );

    println!("Manifest        : {}", result.manifest_path.display());

    println!("Status          : PASS");
    println!("{}", "=".repeat(80));

    Ok(success(
        result.job_id,
        &result.dataset_path,
        &result.manifest_path,
        merged.registration,
    ))
}

fn success(
    job_id: u64,
    dataset: &Path,
    manifest: &Path,
    registration: serde_json::Value,
) -> serde_json::Value {
    serde_json::json!({
        "schema_version": 1,
        "kind": "merge_result",
        "status": "complete",
        "job_id": job_id,
        "dataset_path": dataset,
        "manifest_path": manifest,
        "registration_evidence": registration,
    })
}

fn save_result(path: &Path, result: &serde_json::Value) -> std::io::Result<()> {
    use std::io::Write;
    let mut file = fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(path)?;
    writeln!(file, "{result}")?;
    file.sync_all()?;
    fs::File::open(
        path.parent()
            .filter(|p| !p.as_os_str().is_empty())
            .unwrap_or(Path::new(".")),
    )?
    .sync_all()
}

pub fn run(arguments: Vec<OsString>) -> ExitCode {
    let arguments: Vec<String> = arguments
        .into_iter()
        .map(|argument| argument.to_string_lossy().into_owned())
        .collect();
    let args = match parse_args(arguments.into_iter()) {
        Ok(args) => args,
        Err(error) => {
            eprintln!("Merge argument error: {error}");
            return ExitCode::FAILURE;
        }
    };
    let path = args.result_file.clone();
    let managed = args.config_origin.is_some();
    let result = execute_job(args);
    if let Some(path) = path {
        let failure;
        let report = match &result {
            Ok(value) => value,
            Err(error) => {
                failure = serde_json::json!({
                    "schema_version": 1,
                    "kind": "merge_result",
                    "status": "failed",
                    "error": error,
                });
                &failure
            }
        };
        if let Err(error) = save_result(&path, report) {
            eprintln!("Cannot persist merge result: {error}");
            return ExitCode::FAILURE;
        }
    }
    match result {
        Ok(_) => ExitCode::SUCCESS,
        Err(error) => {
            if !managed {
                eprintln!("Merge failed: {error}");
            }
            ExitCode::FAILURE
        }
    }
}
