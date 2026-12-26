//! A small deterministic market: two instruments, trades and whole L2 messages,
//! decoded by the same processors the historical engine uses.

use csv::ByteRecord;
use rust_decimal::Decimal;
use serde_json::json;
use spectra_book::SequencePolicy;
use spectra_canonical_v1::ContextTable;
use spectra_canonical_v1::Exchange;
use spectra_canonical_v1::NumericContext;
use spectra_canonical_v1::StreamContext;
use spectra_instruments::InstrumentKind;
use spectra_instruments::InstrumentSpec;
use spectra_instruments::QuantityEncoding;
use spectra_normalize::formats::depth::DepthContext;
use spectra_normalize::formats::depth::DepthProcessor;
use spectra_normalize::formats::trades::TradeContext;
use spectra_normalize::formats::trades::TradeProcessor;
use spectra_normalize::schema::NormalizationConfig;
use spectra_normalize::schema::TargetSchema;
use spectra_numerics::TimestampEncoding;
use spectra_pipeline::PipelineInput;
use spectra_pipeline::SourceEvent;

fn spec(tick: &str) -> InstrumentSpec {
    InstrumentSpec {
        instrument_kind: InstrumentKind::Spot,
        contract_kind: None,
        tick_size: tick.parse().unwrap(),
        contract_value: None,
        contract_value_asset: None,
    }
}

fn config(target_schema: TargetSchema, rules: serde_json::Value) -> NormalizationConfig {
    NormalizationConfig {
        timestamp_encoding: TimestampEncoding::Milliseconds,
        quantity_encoding: QuantityEncoding::Base,
        target_schema,
        rules,
    }
}

/// CSV rows of `timestamp,price,size,side`.
pub fn trades(csv: &str, tick: &str) -> Vec<SourceEvent> {
    let rules = json!({
        "event_timestamp": {"source": "timestamp"},
        "price": {"source": "price"},
        "quantity": {"source": "size"},
        "side": {"source": "side", "transform": "casefold"}
    });
    let mut reader = csv::Reader::from_reader(csv.as_bytes());
    let headers: ByteRecord = reader.byte_headers().unwrap().clone();
    let processor = TradeProcessor::new(
        &headers,
        config(TargetSchema::Trade, rules),
        spec(tick),
        TradeContext {
            exchange: Exchange::Bybit,
            instrument_id: 1,
            symbol: "fixture".into(),
            stream_id: "fixture".into(),
        },
    )
    .unwrap();
    reader
        .byte_records()
        .map(|record| SourceEvent::Trade(processor.decode_record(&record.unwrap()).unwrap()))
        .collect()
}

fn depth_rules(kind: &str, extra: (&str, serde_json::Value)) -> NormalizationConfig {
    let mut rules = json!({
        "event_filter": {"source": "type", "equals": kind},
        "event_timestamp": {"source": "ts"},
        "bids": {"source": "b", "price_index": 0, "quantity_index": 1},
        "asks": {"source": "a", "price_index": 0, "quantity_index": 1},
        "sequence_start": {"source": "u"}
    });
    rules[extra.0] = extra.1;
    config(TargetSchema::Depth, rules)
}

pub fn depth_processor(tick: &str) -> DepthProcessor {
    DepthProcessor::new(
        &[
            depth_rules("snapshot", ("snapshot", json!({"type": "single_event"}))),
            depth_rules(
                "delta",
                (
                    "update_semantics",
                    json!({"type": "absolute_level", "zero_quantity": "delete",
                           "nonzero_quantity": "set"}),
                ),
            ),
        ],
        spec(tick),
        DepthContext {
            exchange: Exchange::Bybit,
            instrument_id: 2,
            symbol: "ETHBTC".into(),
            stream_id: "ethbtc.depth".into(),
        },
        SequencePolicy::Consecutive,
    )
    .unwrap()
}

/// A snapshot, a two-level change and a message that changes nothing.
pub fn depth() -> Vec<SourceEvent> {
    let mut processor = depth_processor("0.00001");
    [
        json!({"type":"snapshot","ts":1002,"u":1,"b":[["0.04000","3"]],"a":[["0.04010","2"]]}),
        json!({"type":"delta","ts":1004,"u":2,"b":[["0.04000","0"]],"a":[["0.04020","5"]]}),
        json!({"type":"delta","ts":1006,"u":3,"b":[],"a":[["0.04020","5"]]}),
    ]
    .iter()
    .map(|message| SourceEvent::Depth {
        outcome: processor.process_record_with_boundary(message).unwrap(),
        coverage: None,
    })
    .collect()
}

#[allow(clippy::too_many_arguments)]
fn stream(
    instrument_id: i64,
    symbol: &str,
    stream_id: &str,
    (base, quote): (&str, &str),
    tick: &str,
    lot: &str,
) -> StreamContext {
    StreamContext {
        exchange: Exchange::Bybit,
        instrument_id,
        symbol: symbol.into(),
        stream_id: stream_id.into(),
        base_currency: base.into(),
        quote_currency: quote.into(),
        numeric: NumericContext {
            spec: spec(tick),
            revision: 1,
            unit: QuantityEncoding::Base,
            lot_size: Some(lot.parse::<Decimal>().unwrap()),
            effective: None,
        },
    }
}

/// BTCUSDT trades price the ETHBTC trades and book in USDT.
pub fn input() -> PipelineInput {
    let mut contexts = ContextTable::default();
    let reference = contexts
        .register(stream(
            1,
            "BTCUSDT",
            "btcusdt.trades",
            ("BTC", "USDT"),
            "0.01",
            "0.001",
        ))
        .unwrap();
    contexts
        .register(stream(
            2,
            "ETHBTC",
            "ethbtc.trades",
            ("ETH", "BTC"),
            "0.00001",
            "0.001",
        ))
        .unwrap();
    contexts
        .register(stream(
            2,
            "ETHBTC",
            "ethbtc.depth",
            ("ETH", "BTC"),
            "0.00001",
            "0.001",
        ))
        .unwrap();
    PipelineInput {
        contexts,
        streams: vec![
            trades(
                "timestamp,price,size,side\n1000,100000.00,0.5,buy\n1005,100100.00,0.25,sell\n",
                "0.01",
            ),
            trades(
                "timestamp,price,size,side\n999,0.04001,1,buy\n1003,0.04005,2,sell\n",
                "0.00001",
            ),
            depth(),
        ],
        references: vec![reference],
    }
}
