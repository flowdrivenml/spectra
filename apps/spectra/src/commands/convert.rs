use spectra_historical::convert::PreparedConversion;
use spectra_historical::convert::execution::CombinedReferenceSelection;
use spectra_historical::convert::execution::PhysicalConversionMetrics;
use spectra_historical::convert::execution::build_combined_reference_checkpoints_with_progress;
use spectra_historical::convert::execution::build_conversion_checkpoints_with_progress;
use spectra_historical::convert::execution::build_conversion_partition_plan;
use spectra_historical::convert::execution::build_conversion_partition_plan_with_count;
use spectra_historical::convert::execution::build_depth_reference_checkpoints_with_progress;
use spectra_historical::convert::execution::execute_parallel_combined_conversion_with_progress;
use spectra_historical::convert::execution::execute_parallel_conversion_with_progress;
use spectra_historical::convert::execution::execute_parallel_depth_conversion_with_progress;
use spectra_historical::convert::execution::materialize_depth_conversion_with_progress;
use spectra_historical::convert::execution::materialize_trade_conversion_with_progress;
use spectra_historical::convert::output::ConversionExecutionReceipt;
use spectra_historical::convert::output::ConversionPublication;
use spectra_historical::convert::output::IndexMode;
use spectra_historical::convert::output::conversion_index;
use spectra_historical::convert::output::publish_combined_conversion_with_progress;
use spectra_historical::convert::output::publish_conversion_with_progress;
use spectra_historical::convert::output::publish_depth_conversion_with_progress;
use spectra_historical::convert::prepare_conversion_execution;
use spectra_historical::convert::progress::ConversionOutcome;
use spectra_historical::convert::progress::ConversionPhase;
use spectra_historical::convert::progress::ConversionProgressReporter;
use spectra_historical::job::ConvertJob;
use spectra_historical::job::MergeParquetConfig;
use spectra_historical::job::load_convert_job;
use spectra_historical::merge::PhysicalMergeManifest;
use spectra_historical::merge::UnifiedMergeMode;
use std::ffi::OsString;
use std::io::IsTerminal;
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    time::Instant,
};

use std::println as conversion_println;

// -----------------------------------------------------------------------------
// CLI modes
// -----------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ExecutionMode {
    Validate,
    Materialize,
    Publish,
    Run,
}

struct Args {
    job: PathBuf,
    mode: ExecutionMode,
    workers: Option<usize>,
    tui: bool,
    validation_plan: Option<PathBuf>,
    registration_result: Option<PathBuf>,
}

#[derive(Debug, serde::Serialize)]
struct ConversionRuntime {
    workers: usize,
    parquet: MergeParquetConfig,
}

fn resolve_runtime(args: &Args, job: &ConvertJob) -> Result<ConversionRuntime, String> {
    let workers = args.workers.unwrap_or(job.resources.workers);
    if workers == 0 || workers > job.resources.workers {
        return Err(format!(
            "requested workers {workers} exceed configured limit {}",
            job.resources.workers
        ));
    }
    let per_worker_files = if job.external_reference.is_some() {
        3
    } else {
        2
    };
    let files = workers
        .checked_mul(per_worker_files)
        .and_then(|value| value.checked_add(2));
    if files.is_none_or(|files| files > job.resources.max_open_files) {
        return Err("conversion workers exceed the prepared open-file budget".into());
    }
    let writer_memory = job.parquet.row_group_target_mb.checked_mul(workers as u64);
    if writer_memory.is_none_or(|memory| memory > job.resources.memory_limit_mb) {
        return Err("conversion writer row groups exceed the prepared memory budget".into());
    }
    Ok(ConversionRuntime {
        workers,
        parquet: job.parquet.clone(),
    })
}

// -----------------------------------------------------------------------------
// Entry point
// -----------------------------------------------------------------------------

fn inspect_runtime(path: &Path) -> Result<(), String> {
    use spectra_historical::runtime::config::ConversionRuntimeSettings;
    use spectra_historical::runtime::config::load_conversion_runtime_settings;
    let root = std::env::current_dir().map_err(|e| e.to_string())?;
    let (resources, parquet) =
        load_conversion_runtime_settings(path, &root).map_err(|e| e.to_string())?;
    println!(
        "{}",
        serde_json::to_string(&ConversionRuntimeSettings { resources, parquet })
            .map_err(|e| e.to_string())?
    );
    Ok(())
}

fn save_result(path: &Path, index: &serde_json::Value) -> Result<(), String> {
    let mut file = fs::File::create_new(path).map_err(|error| error.to_string())?;
    serde_json::to_writer(&mut file, index).map_err(|error| error.to_string())?;
    file.sync_all().map_err(|error| error.to_string())
}

pub fn run(command_line: Vec<OsString>) -> std::process::ExitCode {
    let mut arguments = command_line.clone().into_iter();
    let first = arguments.next();
    if first
        .as_deref()
        .is_some_and(|arg| arg == "--runtime-schema")
    {
        if arguments.next().is_some() {
            eprintln!("--runtime-schema takes no arguments");
            std::process::exit(2);
        }
        println!(
            "{}",
            spectra_historical::runtime::config::conversion_runtime_schema()
        );
        return std::process::ExitCode::SUCCESS;
    }
    if let Some(flag @ ("--verify-conversion" | "--verify-legacy-conversion")) =
        first.as_deref().and_then(|arg| arg.to_str())
    {
        let result = match (arguments.next(), arguments.next(), arguments.next()) {
            (Some(path), Some(target), None) => load_convert_job(&path)
                .map_err(|error| error.to_string())
                .and_then(|job| {
                    conversion_index(
                        &job,
                        if flag == "--verify-legacy-conversion" {
                            IndexMode::Legacy
                        } else {
                            IndexMode::Recheck
                        },
                    )
                })
                .and_then(|index| save_result(Path::new(&target), &index)),
            _ => Err("Expected a submitted conversion job and a result path".to_string()),
        };
        if let Err(error) = result {
            eprintln!("{error}");
            std::process::exit(1);
        }
        return std::process::ExitCode::SUCCESS;
    }
    if first.is_some_and(|arg| arg == "--runtime-settings") {
        let result = match (arguments.next(), arguments.next()) {
            (Some(path), None) => inspect_runtime(Path::new(&path)),
            _ => Err("--runtime-settings expects exactly one TOML path".to_owned()),
        };
        if let Err(error) = result {
            eprintln!("{error}");
            std::process::exit(2);
        }
        return std::process::ExitCode::SUCCESS;
    }
    if let Err(error) = execute(command_line) {
        if error == "conversion interrupted" {
            eprintln!("Conversion interrupted");
            std::process::exit(130);
        }
        if error.starts_with("Conversion input validation failed") {
            eprintln!("{error}");
            std::process::exit(3);
        }
        eprintln!("Conversion failed: {error}");
        std::process::exit(1);
    }
    std::process::ExitCode::SUCCESS
}
fn execute_conversion_with_progress(
    job: &ConvertJob,
    staging: &Path,
    runtime: &ConversionRuntime,
    mode: ExecutionMode,
    reporter: &ConversionProgressReporter,
    report_path: Option<&Path>,
) -> Result<(), String> {
    let result = (|| {
        reporter
            .check_interrupted()
            .map_err(|error| error.to_string())?;
        reporter.phase_started(ConversionPhase::SourceValidation);
        let input_error = |error: spectra_core::error::SpectraError| {
            let message = error.to_string();
            if mode == ExecutionMode::Run
                && report_path.is_some()
                && message != "conversion interrupted"
            {
                format!("Conversion input validation failed: {message}")
            } else {
                message
            }
        };
        let prepared = prepare_conversion_execution(job).map_err(input_error)?;
        prepared
            .verify_content(job, reporter)
            .map_err(input_error)?;
        reporter.phase_completed(ConversionPhase::SourceValidation);
        reporter
            .check_interrupted()
            .map_err(|error| error.to_string())?;
        let source_manifest = &prepared.source;
        if mode == ExecutionMode::Validate {
            let plan = &prepared.plan;
            if let Some(path) = report_path {
                let streams: Vec<_> = plan
                    .streams
                    .iter()
                    .map(|stream| {
                        let routes: Vec<_> = stream
                            .paths
                            .iter()
                            .map(|path| {
                                path.currencies
                                    .iter()
                                    .map(|currency| currency.as_str())
                                    .collect::<Vec<_>>()
                            })
                            .collect();
                        let route_kinds: Vec<_> = stream
                            .paths
                            .iter()
                            .map(|path| match path.edges.as_slice() {
                                [] => "Identity".to_owned(),
                                [edge] => format!("{:?}", edge.direction),
                                _ => "Multi-hop".to_owned(),
                            })
                            .collect();
                        serde_json::json!({
                            "stream_id": stream.source.stream_id,
                            "instrument": stream.source.identity.symbol,
                            "source_quote": stream.source.quote_currency.as_str(),
                            "target_quote": plan.target_quote.as_str(),
                            "selected": stream.selected_for_conversion,
                            "routes": routes,
                            "route_kinds": route_kinds,
                        })
                    })
                    .collect();
                let file = std::fs::OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(path)
                    .map_err(|error| {
                        format!("Cannot write validation plan {}: {error}", path.display())
                    })?;
                serde_json::to_writer(
                    file,
                    &serde_json::json!({
                        "schema_version": 1, "streams": streams,
                    }),
                )
                .map_err(|error| error.to_string())?;
            }
            conversion_println!(
                "Validated job {} · {:?} · {} streams · {} references · {} physical rows",
                job.job_id,
                source_manifest.mode,
                plan.source_streams,
                plan.reference_streams,
                source_manifest.events_written
            );
            for stream in &plan.streams {
                let routes = stream
                    .paths
                    .iter()
                    .map(|path| {
                        path.currencies
                            .iter()
                            .map(|currency| currency.as_str())
                            .collect::<Vec<_>>()
                            .join(" → ")
                    })
                    .collect::<Vec<_>>()
                    .join(", ");
                conversion_println!("  {}  {}", stream.source.stream_id, routes);
            }
            return Ok(());
        }

        let provenance = staging.join("conversion-runtime.json");
        let effective = serde_json::to_vec_pretty(&serde_json::json!({
            "runtime": runtime, "job": job,
        }))
        .map_err(|error| error.to_string())?;
        if mode != ExecutionMode::Publish {
            materialize_with_reporter(job, &prepared, staging, runtime, reporter)?;
            let mut file = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&provenance)
                .map_err(|error| error.to_string())?;
            file.write_all(&effective)
                .and_then(|()| file.sync_all())
                .map_err(|error| error.to_string())?;
        }
        reporter
            .check_interrupted()
            .map_err(|error| error.to_string())?;
        if mode == ExecutionMode::Materialize {
            conversion_println!("Status           : MATERIALIZED (UNPUBLISHED)");
            conversion_println!(
                "Receipt          : {}",
                staging.join("execution.json").display()
            );
            conversion_println!("Runtime          : {}", provenance.display());
        } else {
            let pinned = fs::read(&provenance)
                .map_err(|error| format!("cannot read staged conversion runtime: {error}"))?;
            if pinned != effective {
                return Err("prepared conversion job or runtime differs from materialization; use the original job and worker count".to_owned());
            }
            let published =
                publish_with_reporter(job, source_manifest, staging, runtime.workers, reporter)?;
            if let Some(path) = report_path {
                let index = conversion_index(job, IndexMode::Published(published))?;
                save_result(path, &index)?;
            }
            if mode == ExecutionMode::Publish
                && reporter.is_enabled()
                && let Ok(receipt) = ConversionExecutionReceipt::load(&job.output.dataset_path)
            {
                reporter.emit(
                    spectra_historical::convert::progress::ConversionProgressEvent::PublishedReceipt(receipt),
                );
            }
        }
        Ok(())
    })();
    let outcome = match &result {
        Ok(()) if mode == ExecutionMode::Validate => ConversionOutcome::Validated,
        Ok(()) if mode == ExecutionMode::Materialize => ConversionOutcome::Materialized,
        Ok(()) => ConversionOutcome::Published,
        Err(error) if error == "conversion interrupted" => ConversionOutcome::Interrupted,
        Err(error) => ConversionOutcome::Failed(error.clone()),
    };
    reporter.finished(outcome);
    result
}

fn execute(command_line: Vec<OsString>) -> Result<(), String> {
    let args = parse_args(
        command_line
            .into_iter()
            .map(|argument| argument.to_string_lossy().into_owned()),
    )?;

    let job_path = &args.job;
    let job = load_convert_job(job_path).map_err(|error| error.to_string())?;
    let runtime = resolve_runtime(&args, &job)?;
    let source_manifest = load_source_manifest(&job.input_merge)?;
    let output = job.output.dataset_path.clone();
    let staging = output.with_extension("staging");
    if args.tui {
        if !std::io::stdin().is_terminal() || !std::io::stdout().is_terminal() {
            return Err("dashboard error: --tui requires an interactive terminal".to_owned());
        }

        {
            return Err("the terminal dashboard is not included in this build".to_owned());
        }
    }
    conversion_println!();
    conversion_println!("{}", "=".repeat(80));
    conversion_println!("SPECTRA — PHYSICAL CONVERSION");
    conversion_println!("{}", "=".repeat(80));

    conversion_println!("Job             : {}", job_path.display());
    conversion_println!("Mode            : {:?}", args.mode);
    conversion_println!("Input           : {}", job.input_merge.display());
    conversion_println!("Output          : {}", output.display());
    conversion_println!("Staging         : {}", staging.display());
    conversion_println!("Physical rows     : {}", source_manifest.events_written);
    conversion_println!(
        "Market events     : {}",
        source_manifest.events_written - source_manifest.reconstruction_events
    );
    conversion_println!(
        "Reconstruction   : {}",
        source_manifest.reconstruction_events
    );

    execute_conversion_with_progress(
        &job,
        &staging,
        &runtime,
        args.mode,
        &ConversionProgressReporter::disabled(),
        args.validation_plan
            .as_deref()
            .or(args.registration_result.as_deref()),
    )
}

// -----------------------------------------------------------------------------
// Materialization
// -----------------------------------------------------------------------------

fn materialize_with_reporter(
    job: &ConvertJob,
    prepared: &PreparedConversion,
    staging: &Path,
    runtime: &ConversionRuntime,
    reporter: &ConversionProgressReporter,
) -> Result<(), String> {
    match prepared.source.mode {
        UnifiedMergeMode::Trades => {
            materialize_trades_with_reporter(job, prepared, staging, runtime, reporter)
        }
        UnifiedMergeMode::Depth => {
            materialize_depth_with_reporter(job, prepared, staging, runtime, reporter)
        }
        UnifiedMergeMode::Combined => {
            materialize_combined_with_reporter(job, prepared, staging, runtime, reporter)
        }
    }
}

fn materialize_trades_with_reporter(
    job: &ConvertJob,
    prepared: &PreparedConversion,
    staging: &Path,
    runtime: &ConversionRuntime,
    reporter: &ConversionProgressReporter,
) -> Result<(), String> {
    let source_manifest = &prepared.source;
    let plan = &prepared.plan;
    if job.output.dataset_path.exists() {
        return Err(format!(
            "converted dataset already exists: {}",
            job.output.dataset_path.display()
        ));
    }

    if staging.exists() {
        return Err(format!(
            "conversion staging directory already exists: {}",
            staging.display()
        ));
    }

    let workers = runtime.workers;
    let parquet = &runtime.parquet;

    let start = Instant::now();

    let metrics: PhysicalConversionMetrics = if workers == 1 {
        // -------------------------------------------------------------
        // Sequential execution
        // -------------------------------------------------------------

        materialize_trade_conversion_with_progress(
            job,
            source_manifest,
            plan,
            staging,
            parquet,
            reporter,
        )
        .map_err(|error| error.to_string())?
    } else {
        // -------------------------------------------------------------
        // Parallel execution
        // -------------------------------------------------------------

        reporter.phase_started(ConversionPhase::PartitionPlanning);

        let partitions =
            build_conversion_partition_plan(&job.input_merge, source_manifest, workers)
                .map_err(|error| error.to_string())?;

        reporter.phase_completed(ConversionPhase::PartitionPlanning);

        conversion_println!("Requested workers : {}", workers);
        conversion_println!("Partitions        : {}", partitions.partitions.len());

        let prepass_start = Instant::now();

        reporter.phase_started(ConversionPhase::ReferencePrepass);

        let prepass = build_conversion_checkpoints_with_progress(
            job,
            &job.input_merge,
            source_manifest,
            plan,
            &partitions,
            reporter,
        )
        .map_err(|error| error.to_string())?;

        reporter.phase_completed(ConversionPhase::ReferencePrepass);

        conversion_println!(
            "Reference prepass : {:.3} s",
            prepass_start.elapsed().as_secs_f64()
        );

        let result = execute_parallel_conversion_with_progress(
            job,
            source_manifest,
            plan,
            &partitions,
            &prepass,
            staging,
            workers,
            parquet,
            reporter,
        )
        .map_err(|error| error.to_string())?;

        conversion_println!("Workers used      : {}", result.workers_used);

        result.metrics
    };
    reporter
        .check_interrupted()
        .map_err(|error| error.to_string())?;
    reporter.phase_started(ConversionPhase::ExecutionReceipt);
    // Persist execution metrics for a later publish-only invocation.
    let receipt =
        ConversionExecutionReceipt::new(job.job_id, &metrics).map_err(|error| error.to_string())?;

    receipt.write(staging).map_err(|error| error.to_string())?;
    reporter.phase_completed(ConversionPhase::ExecutionReceipt);
    let elapsed = start.elapsed().as_secs_f64();

    conversion_println!();
    conversion_println!("{}", "=".repeat(80));
    conversion_println!("CONVERSION MATERIALIZATION SUMMARY");
    conversion_println!("{}", "=".repeat(80));

    conversion_println!("Events read      : {}", metrics.events_read);
    conversion_println!("Events written   : {}", metrics.events_written);
    conversion_println!("Identity         : {}", metrics.identity_events);
    conversion_println!("Converted        : {}", metrics.converted_events);
    conversion_println!("Unavailable      : {}", metrics.unavailable_events);
    conversion_println!("Reference updates: {}", metrics.reference_updates);
    conversion_println!("Files            : {}", metrics.files_written);
    conversion_println!("Row groups       : {}", metrics.row_groups_written);
    conversion_println!("Elapsed          : {:.3} s", elapsed);

    if elapsed > 0.0 {
        conversion_println!(
            "Throughput       : {:.0} events/s",
            metrics.events_written as f64 / elapsed
        );
    }

    conversion_println!(
        "Receipt          : {}",
        staging.join("execution.json").display()
    );
    conversion_println!("Status           : MATERIALIZED — NOT COMMITTED");

    Ok(())
}

fn materialize_depth_with_reporter(
    job: &ConvertJob,
    prepared: &PreparedConversion,
    staging: &Path,
    runtime: &ConversionRuntime,
    reporter: &ConversionProgressReporter,
) -> Result<(), String> {
    let source_manifest = &prepared.source;
    let plan = &prepared.plan;
    if job.output.dataset_path.exists() {
        return Err("converted depth dataset already exists".to_owned());
    }

    if staging.exists() {
        return Err("depth conversion staging directory already exists".to_owned());
    }

    let references = prepared
        .external
        .as_ref()
        .expect("validated depth reference");
    let reference_directory = job
        .conversion
        .reference_merge
        .as_deref()
        .expect("validated depth reference path");

    let workers = runtime.workers;
    let parquet = &runtime.parquet;

    let start = Instant::now();

    let metrics = if workers == 1 {
        materialize_depth_conversion_with_progress(
            job,
            source_manifest,
            references,
            plan,
            staging,
            parquet,
            None,
            reporter,
        )
        .map_err(|error| error.to_string())?
    } else {
        reporter.phase_started(ConversionPhase::PartitionPlanning);
        let partitions =
            build_conversion_partition_plan(&job.input_merge, source_manifest, workers)
                .map_err(|error| error.to_string())?;

        reporter.phase_completed(ConversionPhase::PartitionPlanning);
        conversion_println!("Requested workers : {}", workers);
        conversion_println!("Partitions        : {}", partitions.partitions.len());

        let prepass_start = Instant::now();

        reporter.phase_started(ConversionPhase::ReferencePrepass);

        let prepass = build_depth_reference_checkpoints_with_progress(
            &job.input_merge,
            source_manifest,
            reference_directory,
            references,
            plan,
            &partitions,
            reporter,
        )
        .map_err(|error| error.to_string())?;

        reporter.phase_completed(ConversionPhase::ReferencePrepass);

        conversion_println!(
            "Reference prepass : {:.3} s",
            prepass_start.elapsed().as_secs_f64()
        );

        let result = execute_parallel_depth_conversion_with_progress(
            job,
            source_manifest,
            references,
            plan,
            &partitions,
            &prepass,
            staging,
            workers,
            parquet,
            reporter,
        )
        .map_err(|error| error.to_string())?;

        conversion_println!("Workers used      : {}", result.workers_used);

        result.metrics
    };
    reporter
        .check_interrupted()
        .map_err(|error| error.to_string())?;
    reporter.phase_started(ConversionPhase::ExecutionReceipt);
    let receipt = ConversionExecutionReceipt::new_depth(job.job_id, &metrics)
        .map_err(|error| error.to_string())?;

    receipt.write(staging).map_err(|error| error.to_string())?;
    reporter.phase_completed(ConversionPhase::ExecutionReceipt);
    let elapsed = start.elapsed().as_secs_f64();

    conversion_println!();
    conversion_println!("{}", "=".repeat(80));
    conversion_println!("DEPTH CONVERSION MATERIALIZATION SUMMARY");
    conversion_println!("{}", "=".repeat(80));

    conversion_println!("Events read       : {}", metrics.events_read);
    conversion_println!("Events written    : {}", metrics.events_written);
    conversion_println!("Depth levels      : {}", metrics.levels_read);
    conversion_println!("Identity          : {}", metrics.identity_events);
    conversion_println!("Converted         : {}", metrics.converted_events);
    conversion_println!("Unavailable       : {}", metrics.unavailable_events);
    conversion_println!("Converted levels  : {}", metrics.levels_converted);
    conversion_println!("Unavailable levels: {}", metrics.levels_unavailable);
    conversion_println!("Reference updates : {}", metrics.reference_updates);
    conversion_println!("Files             : {}", metrics.files_written);
    conversion_println!("Row groups        : {}", metrics.row_groups_written);
    conversion_println!("Elapsed           : {:.3} s", elapsed);

    if elapsed > 0.0 {
        conversion_println!(
            "Throughput        : {:.0} events/s",
            metrics.events_written as f64 / elapsed
        );
    }

    Ok(())
}

// -----------------------------------------------------------------------------
// Publication
// -----------------------------------------------------------------------------

fn publish_with_reporter(
    job: &ConvertJob,
    source_manifest: &PhysicalMergeManifest,
    staging: &Path,
    workers: usize,
    reporter: &ConversionProgressReporter,
) -> Result<ConversionPublication, String> {
    if !staging.is_dir() {
        return Err(format!(
            "conversion staging directory does not exist: {}",
            staging.display()
        ));
    }

    if job.output.dataset_path.exists() {
        return Err(format!(
            "converted dataset already exists: {}",
            job.output.dataset_path.display()
        ));
    }

    let start = Instant::now();

    let result = match source_manifest.mode {
        UnifiedMergeMode::Trades => {
            publish_conversion_with_progress(job, source_manifest, staging, reporter)
        }

        UnifiedMergeMode::Depth => {
            publish_depth_conversion_with_progress(job, source_manifest, staging, workers, reporter)
        }

        UnifiedMergeMode::Combined => publish_combined_conversion_with_progress(
            job,
            source_manifest,
            staging,
            workers,
            reporter,
        ),
    }
    .map_err(|error| error.to_string())?;

    print_publication(&result, start.elapsed().as_secs_f64());

    Ok(result)
}

fn print_publication(result: &ConversionPublication, elapsed: f64) {
    conversion_println!();
    conversion_println!("{}", "=".repeat(80));
    conversion_println!("CONVERSION PUBLICATION SUMMARY");
    conversion_println!("{}", "=".repeat(80));

    conversion_println!("Dataset          : {}", result.dataset_path.display());
    conversion_println!("Manifest         : {}", result.manifest_path.display());
    conversion_println!(
        "Receipt          : {}",
        result.dataset_path.join("execution.json").display()
    );
    conversion_println!(
        "Runtime          : {}",
        result
            .dataset_path
            .join("conversion-runtime.json")
            .display()
    );
    conversion_println!("Events           : {}", result.events_written);
    conversion_println!("Files            : {}", result.files_written);
    conversion_println!("Validation time  : {:.3} s", elapsed);
    conversion_println!("Status           : PUBLISHED");
}

// -----------------------------------------------------------------------------
// Source manifest
// -----------------------------------------------------------------------------

fn load_source_manifest(directory: &Path) -> Result<PhysicalMergeManifest, String> {
    let path = directory.join("manifest.json");

    let manifest: PhysicalMergeManifest = serde_json::from_slice(
        &fs::read(&path).map_err(|error| format!("cannot read source manifest: {error}"))?,
    )
    .map_err(|error| format!("invalid source manifest: {error}"))?;

    manifest.validate().map_err(|error| error.to_string())?;

    Ok(manifest)
}

// -----------------------------------------------------------------------------
// Arguments
// -----------------------------------------------------------------------------

fn parse_args(mut args: impl Iterator<Item = String>) -> Result<Args, String> {
    let mut job = None;
    let mut mode = None;
    let mut workers = None;
    let mut tui = false;
    let mut validation_plan = None;
    let mut registration_result = None;
    while let Some(argument) = args.next() {
        match argument.as_str() {
            "--project-root" | "--config" | "--catalog" | "--normalization-root" => {
                return Err(format!(
                    "{argument} is obsolete for prepared conversion jobs; re-prepare the job"
                ));
            }
            "--registration-result" => {
                if registration_result.is_some() {
                    return Err("duplicate --registration-result argument".to_owned());
                }
                registration_result = Some(PathBuf::from(
                    args.next().ok_or("missing --registration-result value")?,
                ));
            }
            "--validation-plan" => {
                if validation_plan.is_some() {
                    return Err("duplicate --validation-plan argument".to_owned());
                }
                validation_plan = Some(PathBuf::from(
                    args.next().ok_or("missing --validation-plan value")?,
                ));
            }
            "--validate" => set_mode(&mut mode, ExecutionMode::Validate)?,
            "--job" => {
                job = Some(PathBuf::from(args.next().ok_or("missing --job value")?));
            }
            "--tui" => {
                tui = true;
            }
            "--materialize" => {
                set_mode(&mut mode, ExecutionMode::Materialize)?;
            }

            "--publish" => {
                set_mode(&mut mode, ExecutionMode::Publish)?;
            }

            "--run" => {
                set_mode(&mut mode, ExecutionMode::Run)?;
            }

            "--help" | "-h" => {
                conversion_println!(
                    "Usage: spectra convert --job PATH \
                     [--validate | --materialize | --publish | --run] \
                     [--workers N] [--validation-plan PATH] [--registration-result PATH]\n       spectra convert --runtime-settings PATH | --runtime-schema",
                );

                std::process::exit(0);
            }
            "--workers" => {
                if workers.is_some() {
                    return Err("duplicate --workers argument".to_owned());
                }

                let value = args.next().ok_or("missing --workers value")?;

                let count = value
                    .parse::<usize>()
                    .map_err(|_| "invalid --workers value")?;

                if count == 0 {
                    return Err("--workers must be positive".to_owned());
                }

                workers = Some(count);
            }

            other => {
                return Err(format!("unknown argument: {other}"));
            }
        }
    }

    if validation_plan.is_some() && (mode != Some(ExecutionMode::Validate) || tui) {
        return Err("--validation-plan requires noninteractive --validate".to_owned());
    }
    if registration_result.is_some()
        && !matches!(mode, Some(ExecutionMode::Run | ExecutionMode::Publish))
    {
        return Err("--registration-result requires --run or --publish".to_owned());
    }
    Ok(Args {
        job: job.ok_or("missing required --job argument")?,
        mode: mode.unwrap_or(ExecutionMode::Run),
        workers,
        tui,
        validation_plan,
        registration_result,
    })
}

fn set_mode(current: &mut Option<ExecutionMode>, requested: ExecutionMode) -> Result<(), String> {
    if current.is_some() {
        return Err("conversion execution modes are mutually exclusive".to_owned());
    }

    *current = Some(requested);

    Ok(())
}

fn materialize_combined_with_reporter(
    job: &ConvertJob,
    prepared: &PreparedConversion,
    staging: &Path,
    runtime: &ConversionRuntime,
    reporter: &ConversionProgressReporter,
) -> Result<(), String> {
    let source_manifest = &prepared.source;
    let plan = &prepared.plan;
    if job.output.dataset_path.exists() {
        return Err("converted combined dataset already exists".to_owned());
    }

    if staging.exists() {
        return Err("combined conversion staging already exists".to_owned());
    }

    if source_manifest.mode != UnifiedMergeMode::Combined {
        return Err("combined materializer requires combined source".to_owned());
    }

    // ---------------------------------------------------------------------
    // Use the validated physical publication and its reference bindings.
    let reference_directory = job.conversion.reference_merge.as_deref();
    let reference_manifest = prepared.external.as_ref();
    let execution_job = job;

    // ---------------------------------------------------------------------
    // Select internal and external reference streams
    // ---------------------------------------------------------------------

    let selection = CombinedReferenceSelection::resolve(plan, source_manifest, reference_manifest)
        .map_err(|error| error.to_string())?;

    // ---------------------------------------------------------------------
    // Build physical partitions
    // ---------------------------------------------------------------------

    let workers = runtime.workers;
    let requested_partitions = workers
        .checked_mul(4)
        .ok_or("conversion partition count overflow")?;

    reporter.phase_started(ConversionPhase::PartitionPlanning);
    let partitions = build_conversion_partition_plan_with_count(
        &execution_job.input_merge,
        source_manifest,
        requested_partitions,
    )
    .map_err(|error| error.to_string())?;

    reporter.phase_completed(ConversionPhase::PartitionPlanning);
    conversion_println!("Requested workers : {}", workers);
    conversion_println!("Partitions        : {}", partitions.partitions.len());

    // ---------------------------------------------------------------------
    // Build historical reference checkpoints
    // ---------------------------------------------------------------------

    let start = Instant::now();
    let prepass_start = Instant::now();

    reporter.phase_started(ConversionPhase::ReferencePrepass);

    let prepass = build_combined_reference_checkpoints_with_progress(
        &execution_job.input_merge,
        source_manifest,
        reference_directory,
        reference_manifest,
        &selection,
        &partitions,
        reporter,
    )
    .map_err(|error| error.to_string())?;

    reporter.phase_completed(ConversionPhase::ReferencePrepass);

    conversion_println!(
        "Reference prepass : {:.3} s",
        prepass_start.elapsed().as_secs_f64()
    );

    // ---------------------------------------------------------------------
    // Parallel combined materialization
    // ---------------------------------------------------------------------

    let parquet = &runtime.parquet;

    let result = execute_parallel_combined_conversion_with_progress(
        execution_job,
        source_manifest,
        reference_manifest,
        plan,
        &partitions,
        &prepass,
        &selection,
        staging,
        workers,
        parquet,
        reporter,
    )
    .map_err(|error| error.to_string())?;

    // ---------------------------------------------------------------------
    // Persist execution receipt
    // ---------------------------------------------------------------------

    reporter
        .check_interrupted()
        .map_err(|error| error.to_string())?;
    reporter.phase_started(ConversionPhase::ExecutionReceipt);

    let receipt = ConversionExecutionReceipt::new_combined(execution_job.job_id, &result.metrics)
        .map_err(|error| error.to_string())?;

    receipt.write(staging).map_err(|error| error.to_string())?;

    reporter.phase_completed(ConversionPhase::ExecutionReceipt);

    // ---------------------------------------------------------------------
    // Summary
    // ---------------------------------------------------------------------

    let metrics = &result.metrics;
    let elapsed = start.elapsed().as_secs_f64();

    conversion_println!();
    conversion_println!("{}", "=".repeat(80));
    conversion_println!("COMBINED CONVERSION MATERIALIZATION SUMMARY");
    conversion_println!("{}", "=".repeat(80));

    conversion_println!("Events read       : {}", metrics.events_read);
    conversion_println!("Events written    : {}", metrics.events_written);

    conversion_println!("Trades            : {}", metrics.trade_events);
    conversion_println!("Depth             : {}", metrics.depth_events);
    conversion_println!("Depth levels      : {}", metrics.depth_levels_read);

    conversion_println!("Identity          : {}", metrics.identity_events);
    conversion_println!("Converted         : {}", metrics.converted_events);
    conversion_println!("Unavailable       : {}", metrics.unavailable_events);

    conversion_println!("Converted levels  : {}", metrics.depth_levels_converted);
    conversion_println!("Unavailable levels: {}", metrics.depth_levels_unavailable);

    conversion_println!("Internal refs     : {}", metrics.internal_reference_updates);
    conversion_println!("External refs     : {}", metrics.external_reference_updates);

    conversion_println!("Workers used      : {}", result.workers_used);
    conversion_println!("Files             : {}", metrics.files_written);
    conversion_println!("Row groups        : {}", metrics.row_groups_written);
    conversion_println!("Skipped           : {}", metrics.skipped_events);
    conversion_println!("Skipped levels    : {}", metrics.depth_levels_skipped);
    conversion_println!("Elapsed           : {:.3} s", elapsed);

    if elapsed > 0.0 {
        conversion_println!(
            "Throughput        : {:.0} events/s",
            metrics.events_written as f64 / elapsed
        );
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{conversion_fixture, market};

    #[test]
    fn cli_uses_prepared_runtime_and_caps_worker_overrides() {
        let mut job = conversion_fixture::canonical_job();
        job.resources.workers = 2;
        let parse = |args: &[&str]| parse_args(args.iter().map(|value| value.to_string()));
        let args = parse(&["--job", "job.json", "--workers", "1"]).unwrap();
        let runtime = resolve_runtime(&args, &job).unwrap();
        assert_eq!(runtime.workers, 1);
        assert_eq!(runtime.parquet, job.parquet);
        let args = parse(&["--job", "job.json", "--workers", "3"]).unwrap();
        assert!(
            resolve_runtime(&args, &job)
                .unwrap_err()
                .contains("exceed configured limit 2")
        );
        assert!(parse(&["--job", "job.json", "--catalog", "missing.json"]).is_err());
    }

    #[test]
    fn cli_reports_materialization_once_for_each_mode_and_worker_count() {
        use spectra_historical::convert::progress::ConversionProgressEvent as Event;
        use std::sync::mpsc;

        for mode in [
            UnifiedMergeMode::Trades,
            UnifiedMergeMode::Depth,
            UnifiedMergeMode::Combined,
        ] {
            for workers in [1, 2] {
                let temp = tempfile::tempdir().unwrap();
                let root = temp.path();
                let mut job = conversion_fixture::canonical_job();
                job.input_merge = root.join("source");
                job.output.dataset_path = root.join("output");
                job.parquet = market::parquet();
                let source = market::create(&job.input_merge, mode, true);
                job.source = market::prepared_binding(&job.input_merge, &source);
                if mode == UnifiedMergeMode::Depth {
                    let path = root.join("reference");
                    let external = market::create(&path, UnifiedMergeMode::Trades, false);
                    job.external_reference = Some(market::prepared_binding(&path, &external));
                    job.conversion.reference_merge = Some(path);
                }
                let staging = root.join("staging");
                let runtime = ConversionRuntime {
                    workers,
                    parquet: market::parquet(),
                };
                let launch = |mode| {
                    let (send, receive) = mpsc::channel();
                    execute_conversion_with_progress(
                        &job,
                        &staging,
                        &runtime,
                        mode,
                        &ConversionProgressReporter::new(send),
                        None,
                    )
                    .unwrap();
                    receive.try_iter().collect::<Vec<_>>()
                };
                let valid = launch(ExecutionMode::Validate);
                assert!(matches!(
                    valid.as_slice(),
                    [
                        Event::PhaseStarted {
                            phase: ConversionPhase::SourceValidation
                        },
                        Event::PhaseCompleted {
                            phase: ConversionPhase::SourceValidation
                        },
                        Event::Finished(ConversionOutcome::Validated),
                    ]
                ));
                assert!(!staging.exists());
                let mut events = launch(if workers == 1 {
                    ExecutionMode::Materialize
                } else {
                    ExecutionMode::Run
                });
                if workers == 1 {
                    assert!(matches!(
                        events.pop(),
                        Some(Event::Finished(ConversionOutcome::Materialized))
                    ));
                    assert!(staging.is_dir() && !job.output.dataset_path.exists());
                }
                let mut conversion = None;
                let mut completed = None;
                let mut totals = false;
                let mut starts = 0;
                let mut ends = 0;
                let mut prepass_finished = false;
                for (index, event) in events.iter().enumerate() {
                    match event {
                        Event::PhaseCompleted {
                            phase:
                                ConversionPhase::ReferencePrepass | ConversionPhase::TimestampScan,
                        } => prepass_finished = true,
                        Event::PhaseStarted {
                            phase: ConversionPhase::PhysicalConversion,
                        } => {
                            assert!(prepass_finished && conversion.replace(index).is_none());
                        }
                        Event::PartitionStarted { .. } => {
                            assert!(conversion.is_some() && completed.is_none());
                            starts += 1;
                        }
                        Event::PartitionCompleted { .. } => {
                            assert!(conversion.is_some() && completed.is_none());
                            ends += 1;
                        }
                        Event::MaterializationTotals(metrics) => {
                            assert!(!totals && ends > 0 && starts == ends);
                            assert_eq!(metrics.events_written, source.events_written);
                            totals = true;
                        }
                        Event::PhaseCompleted {
                            phase: ConversionPhase::PhysicalConversion,
                        } => {
                            assert!(totals && completed.replace(index).is_none());
                        }
                        Event::PhaseStarted {
                            phase: ConversionPhase::PhysicalValidation,
                        } => {
                            assert!(completed.is_some())
                        }
                        _ => {}
                    }
                }
                assert!(completed > conversion && starts > 0);
                if workers == 1 {
                    let publish = launch(ExecutionMode::Publish);
                    assert!(matches!(
                        publish.last(),
                        Some(Event::Finished(ConversionOutcome::Published))
                    ));
                    assert!(
                        publish
                            .iter()
                            .any(|event| matches!(event, Event::PublishedReceipt(_)))
                    );
                    assert!(!publish.iter().any(|event| matches!(
                        event,
                        Event::PhaseStarted {
                            phase: ConversionPhase::PhysicalConversion
                        }
                    )));
                } else {
                    assert!(matches!(
                        events.last(),
                        Some(Event::Finished(ConversionOutcome::Published))
                    ));
                }
            }
        }
    }
}
