use std::path::{Path, PathBuf};

use crate::support::migration::configuration as load_processing_config;
use spectra_canonical_v1::Trade;
use spectra_core::error::Result;
use spectra_historical::job::ProcessingJob;
use spectra_historical::normalize::metrics::ScopedIntegrityMetrics;
use spectra_historical::normalize::metrics::TaskMetrics;
use spectra_historical::normalize::worker::TradeSink;
use spectra_historical::normalize::worker::process_trade_task_with_metrics;

fn load_policy() -> spectra_historical::job::IntegrityPolicy {
    let root = project_root();

    load_processing_config(
        std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../.."))
            .join("crates/spectra-historical/src/runtime/config/fixtures/runtime.toml"),
        &root,
    )
    .expect("load processing configuration")
    .integrity_policy
}

fn project_root() -> PathBuf {
    Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../..")).to_path_buf()
}

fn load_job() -> ProcessingJob {
    let mut job = crate::support::migration::template("bybit.spot.spot.trades:BTCUSDT").unwrap();
    let dir = crate::support::migration::persistent_path("trades_sink_failure".into());
    let path = dir.join("input.csv");
    let mut text = String::from("id,timestamp,price,volume,side,rpi\n");
    for id in 1..=10 {
        text.push_str(&format!("{id},1250,200,3,buy,0\n"));
    }
    std::fs::write(&path, text).unwrap();
    job.tasks.truncate(1);
    job.tasks[0].input_path = path;
    job.tasks[0].source_compression = spectra_historical::io::container::SourceContainer::Plain;
    job
}

#[test]
fn retains_metrics_after_sink_failure() {
    struct FailingSink {
        writes: u64,
    }

    impl TradeSink for FailingSink {
        fn write_trade(&mut self, _trade: Trade) -> Result<()> {
            self.writes += 1;

            if self.writes == 10 {
                return Err(spectra_core::error::SpectraError::InvalidConfiguration(
                    "intentional sink failure".to_owned(),
                ));
            }

            Ok(())
        }

        fn finish(&mut self) -> Result<()> {
            Ok(())
        }
    }

    let job = load_job();
    let task = &job.tasks[0];

    let mut sink = FailingSink { writes: 0 };
    let mut metrics = TaskMetrics::default();

    let result = process_trade_task_with_metrics(
        task,
        &mut sink,
        &mut metrics,
        &load_policy(),
        &ScopedIntegrityMetrics::default(),
    );

    assert!(result.is_err());

    assert_eq!(metrics.counters.tasks_failed, 1);
    assert_eq!(metrics.counters.tasks_completed, 0);

    assert!(metrics.counters.records_read >= 10);
    assert!(metrics.counters.events_written > 0);
    assert_eq!(metrics.counters.events_written, 9);
}
