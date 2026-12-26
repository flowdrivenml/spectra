//! Every execution mode, and re-reading persisted stages, gives the same rows.

use std::{
    fs::{self, File},
    io::Write,
    path::Path,
};

use arrow_array::{Array, Decimal256Array, RecordBatch, StringArray};
use parquet::arrow::arrow_reader::ParquetRecordBatchReaderBuilder;
use spectra_config::resolve;
use spectra_runtime::{Report, RunError, execute, plan, read_manifest};

const EXAMPLE: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../migration/configs/crypto-example"
);

fn project() -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    for folder in ["", "config", "data"] {
        fs::create_dir_all(dir.path().join(folder)).unwrap();
        for entry in fs::read_dir(Path::new(EXAMPLE).join(folder)).unwrap() {
            let entry = entry.unwrap();
            if entry.file_type().unwrap().is_file() {
                fs::copy(
                    entry.path(),
                    dir.path().join(folder).join(entry.file_name()),
                )
                .unwrap();
            }
        }
    }
    dir
}

fn run(dir: &Path, overrides: &[&str]) -> Result<Report, RunError> {
    let overrides: Vec<String> = overrides.iter().map(|s| s.to_string()).collect();
    let resolved = resolve(&dir.join("spectra.toml"), &overrides).unwrap();
    execute(&resolved, &plan(&resolved)?)
}

fn rows(dataset: &Path) -> RecordBatch {
    let file = File::open(dataset.join("data.parquet")).unwrap();
    let builder = ParquetRecordBatchReaderBuilder::try_new(file).unwrap();
    let schema = builder.schema().clone();
    let batches: Vec<_> = builder.build().unwrap().map(Result::unwrap).collect();
    arrow_select::concat::concat_batches(&schema, &batches).unwrap()
}

fn text<'a>(batch: &'a RecordBatch, name: &str) -> Vec<Option<&'a str>> {
    batch
        .column_by_name(name)
        .unwrap()
        .as_any()
        .downcast_ref::<StringArray>()
        .unwrap()
        .iter()
        .collect()
}

fn decimals(batch: &RecordBatch, name: &str) -> Vec<Option<String>> {
    let column = batch.column_by_name(name).unwrap();
    let array = column.as_any().downcast_ref::<Decimal256Array>().unwrap();
    (0..array.len())
        .map(|i| {
            (!array.is_null(i)).then(|| {
                let text = array.value_as_string(i);
                text.trim_end_matches('0').trim_end_matches('.').to_string()
            })
        })
        .collect()
}

#[test]
fn fused_values_events_from_strictly_earlier_references() {
    let dir = project();
    let report = run(dir.path(), &[]).unwrap();
    let output = rows(&dir.path().join("results/output"));
    // e1 precedes every BTC trade; the snapshot has two levels, the next
    // message two, the last one changes nothing that is emitted as a level.
    assert_eq!(report.events, 5);
    assert_eq!(report.rows, output.num_rows() as u64);
    assert_eq!(report.unavailable.get("missing_reference"), Some(&1));
    assert_eq!(text(&output, "valuation")[0], Some("unavailable"));
    assert_eq!(
        decimals(&output, "target_price")[1].as_deref(),
        Some("4000")
    );
    assert_eq!(decimals(&output, "price")[0].as_deref(), Some("0.04001"));
    assert!(!text(&output, "stream").contains(&Some("btcusdt_trades")));
    let manifest = read_manifest(&dir.path().join("results/output")).unwrap();
    assert_eq!((manifest.kind.as_str(), manifest.events), ("output", 5));
    assert_eq!(manifest.config_sha256, report.config_sha256);
}

#[test]
fn modes_profiles_and_selectors_agree() {
    let reference = project();
    run(reference.path(), &[]).unwrap();
    let expected = rows(&reference.path().join("results/output"));
    for overrides in [
        &["execution.mode=materialized"][..],
        &[
            "execution.mode=hybrid",
            "persist.normalized=true",
            "persist.merged=true",
        ],
        &[
            "canonical.profile=compact_integer",
            "merge.implementation=linear_scan",
        ],
        &["execution.batch_rows=1"],
    ] {
        let dir = project();
        run(dir.path(), overrides).unwrap();
        assert_eq!(
            rows(&dir.path().join("results/output")),
            expected,
            "{overrides:?}"
        );
        assert!(
            fs::read_dir(dir.path().join("results")).unwrap().all(|e| !e
                .unwrap()
                .path()
                .to_string_lossy()
                .contains("partial"))
        );
    }
}

#[test]
fn persisted_stages_are_inputs_to_later_runs() {
    let dir = project();
    run(
        dir.path(),
        &[
            "execution.mode=hybrid",
            "persist.normalized=true",
            "persist.merged=true",
        ],
    )
    .unwrap();
    let expected = rows(&dir.path().join("results/output"));
    let entry = dir.path().join("spectra.toml");
    let header = "schema_version = 1\npipeline = \"config/pipeline.toml\"\n";

    // From the merged dataset: conversion only.
    fs::write(
        &entry,
        format!(
            "{header}[inputs.merged]\nkind = \"timeline\"\nfiles = [\"results/intermediate/merged\"]\n"
        ),
    )
    .unwrap();
    run(dir.path(), &["output.path=results/from-merged"]).unwrap();
    assert_eq!(rows(&dir.path().join("results/from-merged")), expected);

    // From the normalized datasets: merge and conversion.
    let inputs: String = ["btcusdt_trades", "ethbtc_trades", "ethbtc_book"]
        .iter()
        .enumerate()
        .map(|(rank, name)| {
            format!(
                "[inputs.{name}]\nkind = \"timeline\"\nrank = {rank}\n\
                 files = [\"results/intermediate/normalized/{name}\"]\n"
            )
        })
        .collect();
    fs::write(&entry, format!("{header}{inputs}")).unwrap();
    run(dir.path(), &["output.path=results/from-normalized"]).unwrap();
    assert_eq!(rows(&dir.path().join("results/from-normalized")), expected);
}

#[test]
fn a_failed_run_leaves_no_dataset() {
    let dir = project();
    // A sequence gap in the last message.
    let book = dir.path().join("data/ethbtc_book.jsonl");
    let damaged = fs::read_to_string(&book)
        .unwrap()
        .replace("\"u\":3", "\"u\":9");
    fs::write(&book, damaged).unwrap();
    let error = run(dir.path(), &["execution.mode=materialized"]).unwrap_err();
    assert!(error.to_string().contains("line 3"), "{error}");
    let left: Vec<_> = walk(&dir.path().join("results"));
    assert!(left.iter().all(|p| p.is_dir()), "{left:?}");
}

fn walk(dir: &Path) -> Vec<std::path::PathBuf> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    entries
        .flatten()
        .flat_map(|e| {
            let mut paths = walk(&e.path());
            paths.push(e.path());
            paths
        })
        .collect()
}

#[test]
fn outputs_are_never_overwritten_and_problems_are_reported_before_reading() {
    let dir = project();
    run(dir.path(), &[]).unwrap();
    let Err(RunError::Plan(problems)) = run(
        dir.path(),
        &[
            "merge.ordering=causal",
            "integrity.reconciliation=overlap",
            "canonical.profile=x",
        ],
    ) else {
        panic!("expected a planning error");
    };
    assert_eq!(problems.len(), 4, "{problems:?}");
}

#[test]
fn compressed_sources_and_bounded_reordering() {
    let dir = project();
    run(dir.path(), &[]).unwrap();
    let expected = rows(&dir.path().join("results/output"));
    let swapped = "timestamp,price,size,side,id\n1003,0.04005,2,sell,e2\n999,0.04001,1,buy,e1\n";
    let gz = File::create(dir.path().join("data/ethbtc.csv.gz")).unwrap();
    let mut encoder = flate2::write::GzEncoder::new(gz, flate2::Compression::default());
    encoder.write_all(swapped.as_bytes()).unwrap();
    encoder.finish().unwrap();
    let files = "inputs.ethbtc_trades.files=[\"data/ethbtc.csv.gz\"]";
    let error = run(dir.path(), &[files, "output.path=results/strict"]).unwrap_err();
    assert!(error.to_string().contains("regress"), "{error}");
    run(
        dir.path(),
        &[
            files,
            "integrity.reorder_window_ns=10_000_000",
            "output.path=results/reordered",
        ],
    )
    .unwrap();
    assert_eq!(rows(&dir.path().join("results/reordered")), expected);
    let error = run(
        dir.path(),
        &[
            files,
            "integrity.reorder_window_ns=10_000_000",
            "resources.max_reorder_records=1",
            "output.path=results/bounded",
        ],
    )
    .unwrap_err();
    assert!(error.to_string().contains("max_reorder_records"), "{error}");
}
