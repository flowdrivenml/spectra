//! The dataset written by this engine: one Parquet file of events in order and
//! a manifest describing its streams. Every stage writes the same schema, so
//! any dataset can be read back as an input.
//!
//! A trade is one row. A depth message is one row per level change, or one row
//! without a level when it changes nothing. Decimals are Decimal256(76, 28),
//! which holds every input and converted value exactly.

use std::{
    cell::RefCell,
    fs::{self, File},
    path::{Path, PathBuf},
    rc::Rc,
    sync::Arc,
};

use arrow_array::{
    Array, ArrayRef, BooleanArray, Decimal256Array, Int64Array, RecordBatch, RecordBatchReader,
    StringArray, UInt8Array, UInt32Array, UInt64Array,
};
use arrow_buffer::i256;
use arrow_schema::{DataType, Field, Schema, SchemaRef};
use parquet::{
    arrow::{ArrowWriter, arrow_reader::ParquetRecordBatchReaderBuilder},
    basic::{Compression, ZstdLevel},
    file::properties::{EnabledStatistics, WriterProperties},
};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use sha2::Digest;
use spectra_canonical_v1::{
    BookSide, DepthEventBoundary, DepthProcessingOutcome, DepthSourceEventMetadata,
    DepthSourceOperation, EventEnvelope, L2LevelUpdate, StreamContext, TradeSide,
};
use spectra_config::InstrumentEntry;
use spectra_convert::ConversionDecimal;
use spectra_normalize::{formats::trades::DecodedTrade, schema::NormalizedQuantity};
use spectra_pipeline::{Observation, Payload, PipelineError, SourceEvent, Valuation};

use crate::{
    RunError, data,
    sources::{Consumed, Events},
};

pub const TIMELINE_SCHEMA_VERSION: u32 = 1;

const DATA: &str = "data.parquet";
const MANIFEST: &str = "manifest.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Manifest {
    pub schema_version: u32,
    /// `normalized`, `merged` or `output`.
    pub kind: String,
    pub streams: Vec<ManifestStream>,
    pub rows: u64,
    pub events: u64,
    /// SHA-256 of the effective configuration that produced the dataset.
    pub config_sha256: String,
    pub config: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ManifestStream {
    pub stream_id: String,
    /// Only prices conversions.
    pub reference: bool,
    pub quantity_unit: String,
    pub instrument: InstrumentEntry,
}

fn word<T: Serialize>(value: &T) -> String {
    serde_json::to_value(value)
        .ok()
        .and_then(|v| v.as_str().map(str::to_string))
        .unwrap_or_default()
}

impl ManifestStream {
    pub(crate) fn new(context: &StreamContext, reference: bool) -> Self {
        let numeric = &context.numeric;
        let spec = &numeric.spec;
        Self {
            stream_id: context.stream_id.clone(),
            reference,
            quantity_unit: word(&numeric.unit),
            instrument: InstrumentEntry {
                exchange: context.exchange.as_str().to_string(),
                id: context.instrument_id,
                symbol: context.symbol.clone(),
                base: context.base_currency.clone(),
                quote: context.quote_currency.clone(),
                kind: word(&spec.instrument_kind),
                contract_kind: spec.contract_kind.as_ref().map(word),
                tick_size: spec.tick_size.to_string(),
                lot_size: numeric.lot_size.map(|v| v.to_string()),
                contract_value: spec.contract_value.map(|v| v.to_string()),
                contract_value_asset: spec.contract_value_asset.clone(),
            },
        }
    }

    pub(crate) fn context(&self) -> Result<StreamContext, String> {
        crate::plan::context(&self.stream_id, &self.instrument, &self.quantity_unit)
    }
}

/// Read and check a dataset's manifest.
pub fn read_manifest(dataset: &Path) -> Result<Manifest, RunError> {
    let path = dataset.join(MANIFEST);
    let text = fs::read_to_string(&path).map_err(|e| data(path.display(), e))?;
    let manifest: Manifest = serde_json::from_str(&text).map_err(|e| data(path.display(), e))?;
    if manifest.schema_version != TIMELINE_SCHEMA_VERSION {
        return Err(data(
            path.display(),
            format!("unsupported schema_version {}", manifest.schema_version),
        ));
    }
    Ok(manifest)
}

const DECIMAL: DataType = DataType::Decimal256(76, 28);

fn schema() -> SchemaRef {
    use DataType::{Boolean, Int64, UInt8, UInt32, UInt64, Utf8};
    let field = |name: &str, kind: DataType, nullable| Field::new(name, kind, nullable);
    Arc::new(Schema::new(vec![
        field("stream", Utf8, false),
        field("ordinal", UInt64, false),
        field("event_timestamp_ns", Int64, false),
        field("system_timestamp_ns", Int64, true),
        field("kind", Utf8, false),
        field("operation", UInt8, true),
        field("boundary", Utf8, true),
        field("source_ordinal", UInt64, true),
        field("sequence_start", UInt64, true),
        field("sequence_end", UInt64, true),
        field("coverage", UInt32, true),
        field("level", UInt32, true),
        field("side", Utf8, true),
        field("price", DECIMAL, true),
        field("quantity_base", DECIMAL, true),
        field("quantity_quote", DECIMAL, true),
        field("quantity_contracts", DECIMAL, true),
        field("order_count", UInt64, true),
        field("trade_id", Utf8, true),
        field("sequence", UInt64, true),
        field("is_rpi", Boolean, true),
        field("valuation", Utf8, true),
        field("unavailable_reason", Utf8, true),
        field("target_price", DECIMAL, true),
        field("target_quantity_quote", DECIMAL, true),
    ]))
}

#[derive(Default, Clone)]
struct Row {
    stream: String,
    ordinal: u64,
    event_ns: i64,
    system_ns: Option<i64>,
    kind: &'static str,
    operation: Option<u8>,
    boundary: Option<&'static str>,
    source_ordinal: Option<u64>,
    sequence_start: Option<u64>,
    sequence_end: Option<u64>,
    coverage: Option<u32>,
    level: Option<u32>,
    side: Option<&'static str>,
    price: Option<i256>,
    base: Option<i256>,
    quote: Option<i256>,
    contracts: Option<i256>,
    order_count: Option<u64>,
    trade_id: Option<String>,
    sequence: Option<u64>,
    is_rpi: Option<bool>,
    valuation: Option<&'static str>,
    reason: Option<&'static str>,
    target_price: Option<i256>,
    target_quote: Option<i256>,
}

fn exact(value: Option<Decimal>) -> Result<Option<i256>, PipelineError> {
    Ok(value
        .map(|v| ConversionDecimal::from_decimal(v).map(|c| c.mantissa()))
        .transpose()?)
}

fn valued(row: &mut Row, valuation: &Valuation) {
    let (name, price) = match valuation {
        Valuation::NotRequested => return,
        Valuation::Identity(price) => ("identity", Some(price)),
        Valuation::Converted(price) => ("converted", Some(price)),
        Valuation::Unavailable => ("unavailable", None),
    };
    row.valuation = Some(name);
    row.target_price = price.map(ConversionDecimal::mantissa);
}

/// The rows of one event. Without an observation no valuation is recorded.
fn rows(
    stream: &str,
    ordinal: u64,
    event: &SourceEvent,
    observation: Option<&Observation>,
    out: &mut Vec<Row>,
) -> Result<(), PipelineError> {
    let mut row = Row {
        stream: stream.to_string(),
        ordinal,
        ..Row::default()
    };
    match event {
        SourceEvent::Trade(trade) => {
            row.kind = "trade";
            row.event_ns = trade.event_timestamp_ns;
            row.system_ns = trade.system_timestamp_ns;
            row.side = Some(match trade.side {
                TradeSide::Buy => "buy",
                TradeSide::Sell => "sell",
                TradeSide::Unknown => "unknown",
            });
            row.price = exact(Some(trade.price))?;
            row.base = exact(trade.quantity.base)?;
            row.quote = exact(trade.quantity.quote)?;
            row.contracts = exact(trade.quantity.contracts)?;
            row.trade_id = trade.trade_id.clone();
            row.sequence = trade.sequence;
            row.is_rpi = trade.is_rpi;
            if let Some(observation) = observation
                && let Payload::Trade { valuation, .. } = &observation.payload
            {
                valued(&mut row, valuation);
                row.reason = observation.unavailable;
                row.target_quote = observation
                    .target_quote_quantity
                    .as_ref()
                    .map(ConversionDecimal::mantissa);
            }
            out.push(row);
        }
        SourceEvent::Depth { outcome, coverage } => {
            row.kind = "depth";
            row.event_ns = outcome.source.event_timestamp_ns;
            row.system_ns = outcome.source.system_timestamp_ns;
            row.operation = Some(outcome.operation.code());
            row.boundary = Some(match outcome.boundary {
                DepthEventBoundary::Initialization => "initialization",
                DepthEventBoundary::Changes => "changes",
            });
            row.source_ordinal = outcome.source.source_event_ordinal;
            row.sequence_start = outcome.source.sequence_start;
            row.sequence_end = outcome.source.sequence_end;
            row.coverage = *coverage;
            if outcome.events.is_empty() {
                out.push(row);
                return Ok(());
            }
            let valuations = observation.and_then(|o| match &o.payload {
                Payload::Depth { levels, .. } => Some(levels),
                Payload::Trade { .. } => None,
            });
            for (index, update) in outcome.events.iter().enumerate() {
                let mut row = row.clone();
                row.level = Some(index as u32);
                row.side = Some(match update.side {
                    BookSide::Bid => "bid",
                    BookSide::Ask => "ask",
                });
                row.price = exact(Some(update.price))?;
                row.base = exact(update.quantity_base)?;
                row.quote = exact(update.quantity_quote)?;
                row.contracts = exact(update.quantity_contracts)?;
                row.order_count = update.order_count;
                if let Some(level) = valuations.and_then(|v| v.get(index)) {
                    valued(&mut row, &level.3);
                    if level.3 == Valuation::Unavailable {
                        row.reason = observation.and_then(|o| o.unavailable);
                    }
                }
                out.push(row);
            }
        }
    }
    Ok(())
}

fn batch(rows: &[Row]) -> Result<RecordBatch, arrow_schema::ArrowError> {
    macro_rules! column {
        ($array:ty, $value:expr) => {
            Arc::new(<$array>::from_iter(rows.iter().map($value))) as ArrayRef
        };
    }
    let decimals = |value: fn(&Row) -> Option<i256>| {
        Decimal256Array::from_iter(rows.iter().map(value))
            .with_precision_and_scale(76, 28)
            .map(|a| Arc::new(a) as ArrayRef)
    };
    RecordBatch::try_new(
        schema(),
        vec![
            column!(StringArray, |r| Some(r.stream.as_str())),
            column!(UInt64Array, |r| Some(r.ordinal)),
            column!(Int64Array, |r| Some(r.event_ns)),
            column!(Int64Array, |r| r.system_ns),
            column!(StringArray, |r| Some(r.kind)),
            column!(UInt8Array, |r| r.operation),
            column!(StringArray, |r| r.boundary),
            column!(UInt64Array, |r| r.source_ordinal),
            column!(UInt64Array, |r| r.sequence_start),
            column!(UInt64Array, |r| r.sequence_end),
            column!(UInt32Array, |r| r.coverage),
            column!(UInt32Array, |r| r.level),
            column!(StringArray, |r| r.side),
            decimals(|r| r.price)?,
            decimals(|r| r.base)?,
            decimals(|r| r.quote)?,
            decimals(|r| r.contracts)?,
            column!(UInt64Array, |r| r.order_count),
            column!(StringArray, |r| r.trade_id.as_deref()),
            column!(UInt64Array, |r| r.sequence),
            column!(BooleanArray, |r| r.is_rpi),
            column!(StringArray, |r| r.valuation),
            column!(StringArray, |r| r.reason),
            decimals(|r| r.target_price)?,
            decimals(|r| r.target_quote)?,
        ],
    )
}

/// The sibling directory a dataset is built in before it is published.
pub(crate) fn staging(target: &Path) -> PathBuf {
    let mut name = target.file_name().unwrap_or_default().to_os_string();
    name.push(format!(".partial-{}", std::process::id()));
    target.with_file_name(name)
}

/// Writes a dataset into its staging directory. Dropping it unfinished leaves
/// no manifest, so it cannot be read.
pub(crate) struct Writer {
    directory: PathBuf,
    writer: ArrowWriter<File>,
    pending: Vec<Row>,
    batch_rows: usize,
    rows: u64,
    events: u64,
}

impl Writer {
    pub fn create(target: &Path, batch_rows: usize) -> Result<Self, RunError> {
        let directory = staging(target);
        let fail = |e: &dyn std::fmt::Display| data(directory.display(), e);
        if let Some(parent) = directory.parent() {
            fs::create_dir_all(parent).map_err(|e| fail(&e))?;
        }
        fs::create_dir(&directory).map_err(|e| fail(&e))?;
        let file = File::create_new(directory.join(DATA)).map_err(|e| fail(&e))?;
        let properties = WriterProperties::builder()
            .set_compression(Compression::ZSTD(
                ZstdLevel::try_new(3).map_err(|e| fail(&e))?,
            ))
            .set_max_row_group_row_count(Some(batch_rows))
            // Statistics of byte and decimal columns keep every row group's
            // values alive until the file closes: about 200 MB per million rows.
            .set_statistics_enabled(EnabledStatistics::None)
            .set_offset_index_disabled(true)
            .build();
        let writer =
            ArrowWriter::try_new(file, schema(), Some(properties)).map_err(|e| fail(&e))?;
        Ok(Self {
            directory,
            writer,
            pending: Vec::new(),
            batch_rows,
            rows: 0,
            events: 0,
        })
    }

    pub fn write(
        &mut self,
        stream: &str,
        ordinal: u64,
        event: &SourceEvent,
        observation: Option<&Observation>,
    ) -> Result<(), PipelineError> {
        rows(stream, ordinal, event, observation, &mut self.pending)?;
        self.events += 1;
        if self.pending.len() >= self.batch_rows {
            self.flush()
                .map_err(|e| PipelineError::Input(e.to_string()))?;
        }
        Ok(())
    }

    fn flush(&mut self) -> Result<(), RunError> {
        let fail = |e: &dyn std::fmt::Display| data(self.directory.display(), e);
        for rows in self.pending.chunks(self.batch_rows) {
            self.writer
                .write(&batch(rows).map_err(|e| fail(&e))?)
                .map_err(|e| fail(&e))?;
            self.writer.flush().map_err(|e| fail(&e))?;
            self.rows += rows.len() as u64;
        }
        self.pending.clear();
        Ok(())
    }

    /// Complete the dataset in its staging directory and return its size.
    pub fn finish(
        mut self,
        kind: &str,
        streams: Vec<ManifestStream>,
        config: &str,
    ) -> Result<(u64, u64), RunError> {
        self.flush()?;
        let fail = |e: &dyn std::fmt::Display| data(self.directory.display(), e);
        let file = self.writer.into_inner().map_err(|e| fail(&e))?;
        file.sync_all().map_err(|e| fail(&e))?;
        let manifest = Manifest {
            schema_version: TIMELINE_SCHEMA_VERSION,
            kind: kind.into(),
            streams,
            rows: self.rows,
            events: self.events,
            config_sha256: crate::hex(sha2::Sha256::digest(config)),
            config: config.into(),
        };
        let path = self.directory.join(MANIFEST);
        fs::write(
            &path,
            serde_json::to_vec_pretty(&manifest).map_err(|e| fail(&e))?,
        )
        .and_then(|()| File::open(&path)?.sync_all())
        .map_err(|e| fail(&e))?;
        let size = file.metadata().map_err(|e| fail(&e))?.len();
        Ok((self.rows, size))
    }
}

fn decimal(value: i256) -> Result<Decimal, String> {
    let text = value.to_string();
    let (sign, digits) = match text.strip_prefix('-') {
        Some(digits) => ("-", digits),
        None => ("", text.as_str()),
    };
    let digits = format!("{digits:0>29}");
    let (whole, fraction) = digits.split_at(digits.len() - 28);
    let fraction = fraction.trim_end_matches('0');
    let text = match fraction {
        "" => format!("{sign}{whole}"),
        _ => format!("{sign}{whole}.{fraction}"),
    };
    Decimal::from_str_exact(&text).map_err(|e| format!("{text}: {e}"))
}

/// Read one stream of a dataset, in order.
pub(crate) fn events(
    dataset: &Path,
    stream: &str,
    context: &StreamContext,
    batch_rows: usize,
    consumed: Rc<RefCell<Consumed>>,
) -> Result<Events, PipelineError> {
    let path = dataset.join(DATA);
    let fail = {
        let path = path.clone();
        move |e: &dyn std::fmt::Display| PipelineError::Input(format!("{}: {e}", path.display()))
    };
    let file = File::open(&path).map_err(|e| fail(&e))?;
    let reader = ParquetRecordBatchReaderBuilder::try_new(file)
        .map_err(|e| fail(&e))?
        .with_batch_size(batch_rows)
        .build()
        .map_err(|e| fail(&e))?;
    if reader.schema() != schema() {
        return Err(fail(&"not a timeline dataset of this schema version"));
    }
    let stream = stream.to_string();
    let context = context.clone();
    let mut batches = reader;
    let mut current: Option<(RecordBatch, usize)> = None;
    // The message being assembled, keyed by ordinal.
    let mut open: Option<(u64, SourceEvent)> = None;
    let mut done = false;
    Ok(Box::new(std::iter::from_fn(move || {
        loop {
            if done {
                return None;
            }
            let Some((batch, index)) = &mut current else {
                match batches.next() {
                    Some(Ok(batch)) => current = Some((batch, 0)),
                    Some(Err(error)) => {
                        done = true;
                        return Some(Err(fail(&error)));
                    }
                    None => {
                        done = true;
                        return open.take().map(|(_, event)| Ok(event));
                    }
                }
                continue;
            };
            if *index == batch.num_rows() {
                current = None;
                continue;
            }
            let row = *index;
            *index += 1;
            let columns = Columns(batch, row);
            if columns.text(0) != Some(stream.as_str()) {
                continue;
            }
            let ordinal = columns.unsigned(1).unwrap_or_default();
            let level = match columns.level(&context) {
                Ok(level) => level,
                Err(error) => {
                    done = true;
                    return Some(Err(fail(&error)));
                }
            };
            if let Some((current_ordinal, SourceEvent::Depth { outcome, .. })) = &mut open
                && *current_ordinal == ordinal
            {
                outcome.events.extend(level);
                continue;
            }
            let digest = format!("{stream}:{ordinal};");
            {
                let mut consumed = consumed.borrow_mut();
                consumed.digest.update(digest.as_bytes());
            }
            let event = match columns.event(level) {
                Ok(event) => event,
                Err(error) => {
                    done = true;
                    return Some(Err(fail(&error)));
                }
            };
            if let Some((_, previous)) = open.replace((ordinal, event)) {
                return Some(Ok(previous));
            }
        }
    })))
}

struct Columns<'a>(&'a RecordBatch, usize);

impl Columns<'_> {
    fn get<T: 'static>(&self, column: usize) -> Option<&T> {
        let array = self.0.column(column);
        (!array.is_null(self.1))
            .then(|| array.as_any().downcast_ref::<T>())
            .flatten()
    }
    fn text(&self, column: usize) -> Option<&str> {
        self.get::<StringArray>(column).map(|a| a.value(self.1))
    }
    fn unsigned(&self, column: usize) -> Option<u64> {
        self.get::<UInt64Array>(column).map(|a| a.value(self.1))
    }
    fn signed(&self, column: usize) -> Option<i64> {
        self.get::<Int64Array>(column).map(|a| a.value(self.1))
    }
    fn decimal(&self, column: usize) -> Result<Option<Decimal>, String> {
        self.get::<Decimal256Array>(column)
            .map(|a| decimal(a.value(self.1)))
            .transpose()
    }

    fn envelope(&self, context: &StreamContext) -> EventEnvelope {
        EventEnvelope {
            event_timestamp_ns: self.signed(2).unwrap_or_default(),
            system_timestamp_ns: self.signed(3),
            exchange: context.exchange,
            instrument_id: context.instrument_id,
            symbol: context.symbol.clone(),
            stream_id: context.stream_id.clone(),
        }
    }

    /// The level change of a depth row, if it has one.
    fn level(&self, context: &StreamContext) -> Result<Option<L2LevelUpdate>, String> {
        if self.text(4) != Some("depth") || self.get::<UInt32Array>(11).is_none() {
            return Ok(None);
        }
        Ok(Some(L2LevelUpdate {
            envelope: self.envelope(context),
            side: match self.text(12) {
                Some("bid") => BookSide::Bid,
                Some("ask") => BookSide::Ask,
                other => return Err(format!("invalid book side {other:?}")),
            },
            price: self.decimal(13)?.ok_or("level without a price")?,
            quantity_base: self.decimal(14)?,
            quantity_quote: self.decimal(15)?,
            quantity_contracts: self.decimal(16)?,
            order_count: self.unsigned(17),
        }))
    }

    fn event(&self, level: Option<L2LevelUpdate>) -> Result<SourceEvent, String> {
        let event_timestamp_ns = self.signed(2).ok_or("row without a timestamp")?;
        let system_timestamp_ns = self.signed(3);
        match self.text(4) {
            Some("trade") => Ok(SourceEvent::Trade(DecodedTrade {
                event_timestamp_ns,
                system_timestamp_ns,
                price: self.decimal(13)?.ok_or("trade without a price")?,
                quantity: NormalizedQuantity {
                    base: self.decimal(14)?,
                    quote: self.decimal(15)?,
                    contracts: self.decimal(16)?,
                },
                side: match self.text(12) {
                    Some("buy") => TradeSide::Buy,
                    Some("sell") => TradeSide::Sell,
                    _ => TradeSide::Unknown,
                },
                trade_id: self.text(18).map(str::to_string),
                sequence: self.unsigned(19),
                is_rpi: self.get::<BooleanArray>(20).map(|a| a.value(self.1)),
            })),
            Some("depth") => Ok(SourceEvent::Depth {
                coverage: self.get::<UInt32Array>(10).map(|a| a.value(self.1)),
                outcome: DepthProcessingOutcome {
                    boundary: match self.text(6) {
                        Some("initialization") => DepthEventBoundary::Initialization,
                        Some("changes") => DepthEventBoundary::Changes,
                        other => return Err(format!("invalid boundary {other:?}")),
                    },
                    operation: self
                        .get::<UInt8Array>(5)
                        .and_then(|a| DepthSourceOperation::from_code(a.value(self.1)))
                        .ok_or("invalid depth operation")?,
                    events: level.into_iter().collect(),
                    source: DepthSourceEventMetadata {
                        source_event_ordinal: self.unsigned(7),
                        event_timestamp_ns,
                        system_timestamp_ns,
                        sequence_start: self.unsigned(8),
                        sequence_end: self.unsigned(9),
                    },
                },
            }),
            other => Err(format!("invalid event kind {other:?}")),
        }
    }
}
