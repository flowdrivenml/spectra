//! Canonical batches shared by materialization and command line tests.
#![allow(unused_imports)]

use arrow_array::{Array, ListArray, StructArray, UInt8Array};
use arrow_array::{
    ArrayRef, Decimal256Array, Int64Array, RecordBatch, StringArray, UInt64Array, new_null_array,
};
use arrow_buffer::i256;
use parquet::arrow::{ArrowWriter, arrow_reader::ParquetRecordBatchReaderBuilder};
use spectra_book::BookSegment;
use spectra_canonical_v1::Exchange;
use spectra_historical::job::MergeJob;
use spectra_historical::job::MergeOperation;
use spectra_historical::job::MergeOutput;
use spectra_historical::job::MergeParquetConfig;
use spectra_historical::job::MergePartitioning;
use spectra_historical::job::MergeResources;
use spectra_historical::job::MergeTimeRange;
use spectra_historical::merge::DepthTaskInventory;
use spectra_historical::merge::MaterializationBatchLimits;
use spectra_historical::merge::MaterializationPartitionInput;
use spectra_historical::merge::MaterializationPartitionPlan;
use spectra_historical::merge::MaterializationPartitionResult;
use spectra_historical::merge::MaterializationPartitionWorker;
use spectra_historical::merge::MaterializationWorkerLimits;
use spectra_historical::merge::MergeBoundarySummary;
use spectra_historical::merge::UnifiedMergeMode;
use spectra_historical::merge::UnifiedMergeStream;
use spectra_historical::merge::UnifiedMergeStreamKind;
use spectra_historical::merge::UnifiedTimelineBatchBuilder;
use spectra_historical::merge::UnifiedTimelineRecord;
use spectra_historical::merge::execute_parallel_materialization;
use spectra_historical::merge::physical_trade_schema;
use spectra_historical::merge::validate_physical_dataset;
use spectra_historical::merge::validate_physical_partition;
use spectra_historical::normalize::boundary::DepthBoundaryManifest;
use spectra_normalize::formats::depth::DepthEventBoundary;
use spectra_normalize::formats::depth::DepthSourceOperation;
use spectra_storage::parquet::DepthEventBatchBuilder;
use spectra_storage::parquet::DepthSegmentManifest;
use spectra_storage::parquet::IndexedDepthEvent;
use spectra_storage::parquet::depth_schema;
use spectra_storage::parquet::trade_schema;
use std::{fs::File, path::Path, path::PathBuf, sync::Arc};

pub fn decimal(values: &[i64]) -> ArrayRef {
    Arc::new(
        Decimal256Array::from(
            values
                .iter()
                .map(|value| i256::from_i128(*value as i128 * 10_i128.pow(28)))
                .collect::<Vec<_>>(),
        )
        .with_precision_and_scale(76, 28)
        .unwrap(),
    )
}

pub fn canonical_trades(timestamps: &[i64]) -> RecordBatch {
    let schema = trade_schema();
    let n = timestamps.len();

    let prices = vec![78500; n];

    let columns: Vec<ArrayRef> = schema
        .fields()
        .iter()
        .map(|field| match field.name().as_str() {
            "event_timestamp_ns" => Arc::new(Int64Array::from(timestamps.to_vec())) as ArrayRef,

            "exchange" => Arc::new(StringArray::from(vec!["bybit"; n])) as ArrayRef,

            "instrument_id" => Arc::new(Int64Array::from(vec![688; n])) as ArrayRef,

            "symbol" => Arc::new(StringArray::from(vec!["BTCUSDT"; n])) as ArrayRef,

            "stream_id" => Arc::new(StringArray::from(vec![
                "bybit:perpetual:linear:BTCUSDT:trade";
                n
            ])) as ArrayRef,

            "side" => Arc::new(StringArray::from(vec!["buy"; n])) as ArrayRef,

            "price" => decimal(&prices),

            _ => {
                assert!(
                    field.is_nullable(),
                    "unhandled required field: {}",
                    field.name()
                );

                new_null_array(field.data_type(), n)
            }
        })
        .collect();

    RecordBatch::try_new(schema, columns).unwrap()
}

pub fn write_parquet(path: &Path, batch: &RecordBatch) {
    let file = File::create(path).unwrap();

    let mut writer = ArrowWriter::try_new(file, batch.schema(), None).unwrap();

    writer.write(batch).unwrap();
    writer.close().unwrap();
}

pub fn canonical_depth(timestamps: &[i64]) -> RecordBatch {
    let schema = depth_schema();
    let n = timestamps.len();

    let columns: Vec<ArrayRef> = schema
        .fields()
        .iter()
        .map(|field| match field.name().as_str() {
            "event_timestamp_ns" => Arc::new(Int64Array::from(timestamps.to_vec())) as ArrayRef,

            "exchange" => Arc::new(StringArray::from(vec!["bybit"; n])) as ArrayRef,

            "instrument_id" => Arc::new(Int64Array::from(vec![688; n])) as ArrayRef,

            "symbol" => Arc::new(StringArray::from(vec!["BTCUSDT"; n])) as ArrayRef,

            "stream_id" => Arc::new(StringArray::from(vec![
                "bybit:perpetual:linear:BTCUSDT:l2";
                n
            ])) as ArrayRef,

            "side" => Arc::new(StringArray::from(vec!["bid"; n])) as ArrayRef,

            "price" => decimal(&vec![78500; n]),

            _ => {
                assert!(
                    field.is_nullable(),
                    "unhandled required depth field: {}",
                    field.name()
                );

                new_null_array(field.data_type(), n)
            }
        })
        .collect();

    RecordBatch::try_new(schema, columns).unwrap()
}

pub fn depth_event(
    ordinal: u64,
    timestamp: i64,
    offset: u64,
    count: u64,
    boundary: DepthEventBoundary,
) -> IndexedDepthEvent {
    IndexedDepthEvent {
        event_ordinal: ordinal,
        canonical_row_offset: offset,
        canonical_row_count: count,
        event_timestamp_ns: timestamp,
        system_timestamp_ns: Some(timestamp + 5),
        sequence_start: Some(ordinal * 10),
        sequence_end: Some(ordinal * 10 + 1),
        event_boundary: boundary,
        source_operation: DepthSourceOperation::AbsoluteUpdate,
    }
}

pub fn write_depth_events(path: &Path, events: &[IndexedDepthEvent]) {
    let mut builder = DepthEventBatchBuilder::new();

    for event in events {
        builder.push(event.clone());
    }

    let batch = builder.finish().unwrap().unwrap();

    write_parquet(path, &batch);
}
