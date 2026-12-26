//! Quantity, trade and depth normalization, and representation encoding.

use std::{
    hash::{Hash, Hasher},
    sync::Arc,
};

use csv::ByteRecord;
use rust_decimal::Decimal;
use serde_json::{Value, json};
use spectra_bench_support::{
    Mismatch, ParameterSpec, Suite, Work, spectra_suite,
    verify::{exact, exact_sequence},
};
use spectra_book::SequencePolicy;
use spectra_canonical::CanonicalProfile;
use spectra_canonical::CompactProfile;
use spectra_canonical::ContextTable;
use spectra_canonical::DecimalProfile;
use spectra_canonical::Exchange;
use spectra_canonical::NumericContext;
use spectra_canonical::StreamContext;
use spectra_canonical::StreamKey;
use spectra_canonical::TradeRecord;
use spectra_instruments::ContractKind;
use spectra_instruments::InstrumentKind;
use spectra_instruments::InstrumentSpec;
use spectra_instruments::QuantityEncoding;
use spectra_normalize::formats::depth::DepthContext;
use spectra_normalize::formats::depth::DepthProcessor;
use spectra_normalize::formats::trades::DecodedTrade;
use spectra_normalize::formats::trades::TradeContext;
use spectra_normalize::formats::trades::TradeProcessor;
use spectra_normalize::kernels::encode_trade;
use spectra_normalize::schema::NormalizationConfig;
use spectra_normalize::schema::TargetSchema;
use spectra_normalize::schema::normalize_quantity;
use spectra_numerics::TimestampEncoding;

use super::Rng;

fn instrument(contract_kind: Option<ContractKind>) -> InstrumentSpec {
    InstrumentSpec {
        instrument_kind: match contract_kind {
            Some(_) => InstrumentKind::Perpetual,
            None => InstrumentKind::Spot,
        },
        contract_kind,
        tick_size: Decimal::new(1, 2),
        contract_value: contract_kind.map(|_| Decimal::new(1, 1)),
        contract_value_asset: contract_kind.map(|_| "BTC".to_owned()),
    }
}

// ---------------------------------------------------------------- quantity

type Quantities = Vec<(Option<Decimal>, Option<Decimal>, Option<Decimal>)>;

#[derive(Hash)]
pub struct QuantityInput {
    values: Vec<(Decimal, Decimal)>,
    encoding: String,
}

pub fn quantity() -> Suite<QuantityInput, Quantities> {
    spectra_suite! {
        id: "normalize.quantity",
        contract: "normalize.quantity.v1",
        description: "one source quantity to base, quote and contracts",
        unit: "quantity",
        reference: "standard" => |input: Arc<QuantityInput>, _| {
            let (encoding, kind) = match input.encoding.as_str() {
                "base" => (QuantityEncoding::Base, None),
                "quote" => (QuantityEncoding::Quote, None),
                "linear" => (QuantityEncoding::Contracts, Some(ContractKind::Linear)),
                _ => (QuantityEncoding::Contracts, Some(ContractKind::Inverse)),
            };
            let spec = instrument(kind);
            Box::new(move || {
                input.values.iter().map(|&(quantity, price)| {
                    let q = normalize_quantity(quantity, price, encoding, &spec)
                        .expect("generated values are positive");
                    (q.base, q.quote, q.contracts)
                }).collect()
            })
        },
        parameters: [
            ParameterSpec::integer("values", 10_000, (1, 10_000_000), "quantities"),
            ParameterSpec::choice("encoding", &["base", "quote", "linear", "inverse"],
                "source denomination"),
        ],
        workloads: [include_str!("../../../workloads/manifests/quantity.inverse.v1.toml")],
        generate: |params, seed| {
            let mut rng = Rng::new(seed);
            Ok(QuantityInput {
                values: (0..params.int("values")).map(|_| (
                    Decimal::new(1 + rng.below(1_000_000) as i64, 3),
                    Decimal::new(1 + rng.below(10_000_000) as i64, 2),
                )).collect(),
                encoding: params.text("encoding").to_owned(),
            })
        },
        equivalence: ("exact", |expected, actual| exact_sequence(expected, actual)),
        invariants: |input, output| exact(&input.values.len(), &output.len()),
        work: |input| Work {
            operations: input.values.len() as u64,
            events: input.values.len() as u64,
            bytes: (input.values.len() * size_of::<(Decimal, Decimal)>()) as u64,
        },
    }
}

// ------------------------------------------------------------------ trades

fn trade_csv(rows: i64, seed: u64) -> String {
    let mut rng = Rng::new(seed);
    let mut csv = String::from("timestamp,price,size,side\n");
    for row in 0..rows {
        csv.push_str(&format!(
            "{},{}.{:02},{}.{:03},{}\n",
            1_700_000_000_000 + row,
            20_000 + rng.below(1_000),
            rng.below(100),
            rng.below(10),
            1 + rng.below(999),
            if rng.below(2) == 0 { "buy" } else { "sell" },
        ));
    }
    csv
}

fn processor(headers: &ByteRecord) -> TradeProcessor {
    TradeProcessor::new(
        headers,
        NormalizationConfig {
            timestamp_encoding: TimestampEncoding::Milliseconds,
            quantity_encoding: QuantityEncoding::Base,
            target_schema: TargetSchema::Trade,
            rules: json!({
                "event_timestamp": {"source": "timestamp"},
                "price": {"source": "price"},
                "quantity": {"source": "size"},
                "side": {"source": "side", "transform": "casefold"}
            }),
        },
        instrument(None),
        TradeContext {
            exchange: Exchange::Bybit,
            instrument_id: 1,
            symbol: "BTCUSDT".into(),
            stream_id: "trades".into(),
        },
    )
    .expect("valid rules")
}

/// Split CSV into records, so the measured region starts at field decoding.
fn records(csv: &str) -> (ByteRecord, Vec<ByteRecord>) {
    let mut reader = csv::Reader::from_reader(csv.as_bytes());
    let headers = reader.byte_headers().expect("header").clone();
    let records = reader.byte_records().map(|r| r.expect("record")).collect();
    (headers, records)
}

pub struct TradeInput {
    csv: String,
    headers: ByteRecord,
    records: Vec<ByteRecord>,
}

impl Hash for TradeInput {
    fn hash<H: Hasher>(&self, state: &mut H) {
        self.csv.hash(state);
    }
}

fn trade_input(rows: i64, seed: u64) -> TradeInput {
    let csv = trade_csv(rows, seed);
    let (headers, records) = records(&csv);
    TradeInput {
        csv,
        headers,
        records,
    }
}

fn decode(input: &TradeInput, processor: &TradeProcessor) -> Vec<DecodedTrade> {
    input
        .records
        .iter()
        .map(|record| processor.decode_record(record).expect("valid record"))
        .collect()
}

fn rows() -> ParameterSpec {
    ParameterSpec::integer("rows", 10_000, (1, 5_000_000), "source records")
}

fn row_work(input: &TradeInput) -> Work {
    Work {
        operations: input.records.len() as u64,
        events: input.records.len() as u64,
        bytes: input.csv.len() as u64,
    }
}

pub fn trade() -> Suite<TradeInput, Vec<DecodedTrade>> {
    spectra_suite! {
        id: "normalize.trade",
        contract: "normalize.trade.v1",
        description: "CSV records to normalized trade fields",
        unit: "record",
        reference: "standard" => |input: Arc<TradeInput>, _| {
            let processor = processor(&input.headers);
            Box::new(move || decode(&input, &processor))
        },
        parameters: [rows()],
        workloads: [include_str!("../../../workloads/manifests/trade.generated.v1.toml")],
        generate: |params, seed| Ok(trade_input(params.int("rows"), seed)),
        equivalence: ("exact_event_sequence", |expected, actual| {
            exact_sequence(expected, actual)
        }),
        invariants: |input, output| exact(&input.records.len(), &output.len()),
        work: row_work,
    }
}

// ---------------------------------------------------------- representation

pub struct Encoding {
    trades: TradeInput,
    decoded: Vec<DecodedTrade>,
    contexts: ContextTable,
}

impl Hash for Encoding {
    fn hash<H: Hasher>(&self, state: &mut H) {
        self.trades.hash(state);
    }
}

/// Each profile's native records; compared through their decimal values.
pub enum Encoded {
    Decimal(Vec<TradeRecord<Decimal, Decimal>>),
    Compact(
        Arc<Encoding>,
        Vec<
            TradeRecord<
                <CompactProfile as CanonicalProfile>::Price,
                <CompactProfile as CanonicalProfile>::Quantity,
            >,
        >,
    ),
}

fn logical(encoded: &Encoded) -> Vec<(i64, Decimal, Decimal)> {
    match encoded {
        Encoded::Decimal(records) => records
            .iter()
            .map(|r| (r.event_timestamp_ns, r.price, r.quantity))
            .collect(),
        Encoded::Compact(input, records) => {
            let context = &input
                .contexts
                .get(StreamKey(0))
                .expect("registered")
                .numeric;
            records
                .iter()
                .map(|r| {
                    (
                        r.event_timestamp_ns,
                        CompactProfile::decode_price(r.price, context).expect("own stream"),
                        CompactProfile::decode_quantity(r.quantity, context).expect("own stream"),
                    )
                })
                .collect()
        }
    }
}

fn encode<P: CanonicalProfile>(input: &Encoding) -> Vec<TradeRecord<P::Price, P::Quantity>> {
    input
        .decoded
        .iter()
        .map(|trade| encode_trade::<P>(trade, StreamKey(0), &input.contexts).expect("on grid"))
        .collect()
}

pub fn representation() -> Suite<Arc<Encoding>, Encoded> {
    spectra_suite! {
        id: "representation.encode_trade",
        contract: "canonical.profile.v1",
        description: "normalized trades into a canonical profile",
        unit: "trade",
        reference: "decimal" => |input: Arc<Arc<Encoding>>, _| {
            Box::new(move || Encoded::Decimal(encode::<DecimalProfile>(&input)))
        },
        candidates: ["compact_integer" => |input: Arc<Arc<Encoding>>, _| {
            Box::new(move || {
                let records = encode::<CompactProfile>(&input);
                Encoded::Compact(Arc::clone(&input), records)
            })
        }],
        parameters: [rows()],
        workloads: [include_str!("../../../workloads/manifests/representation.generated.v1.toml")],
        generate: |params, seed| {
            let trades = trade_input(params.int("rows"), seed);
            let decoded = decode(&trades, &processor(&trades.headers));
            let mut contexts = ContextTable::default();
            contexts.register(StreamContext {
                exchange: Exchange::Bybit,
                instrument_id: 1,
                symbol: "BTCUSDT".into(),
                stream_id: "trades".into(),
                base_currency: "BTC".into(),
                quote_currency: "USDT".into(),
                numeric: NumericContext {
                    spec: instrument(None),
                    revision: 1,
                    unit: QuantityEncoding::Base,
                    lot_size: Some(Decimal::new(1, 3)),
                    effective: None,
                },
            }).map_err(|e| e.to_string())?;
            Ok(Arc::new(Encoding { trades, decoded, contexts }))
        },
        equivalence: ("semantic_decimal_values", |expected, actual| {
            exact_sequence(&logical(expected), &logical(actual))
        }),
        invariants: |input, output| exact(&input.decoded.len(), &logical(output).len()),
        work: |input| row_work(&input.trades),
    }
}

// ------------------------------------------------------------------- depth

pub struct DepthInput {
    messages: Vec<Value>,
}

impl Hash for DepthInput {
    fn hash<H: Hasher>(&self, state: &mut H) {
        for message in &self.messages {
            message.to_string().hash(state);
        }
    }
}

/// Changes per message, then the final bids and asks.
#[derive(Debug, PartialEq, Eq)]
pub struct DepthOutput {
    changes: Vec<usize>,
    bids: Vec<(Decimal, Option<Decimal>)>,
    asks: Vec<(Decimal, Option<Decimal>)>,
}

fn depth_processor() -> DepthProcessor {
    let config = |kind: &str, key: &str, value: Value| {
        let mut rules = json!({
            "event_filter": {"source": "type", "equals": kind},
            "event_timestamp": {"source": "ts"},
            "bids": {"source": "b", "price_index": 0, "quantity_index": 1},
            "asks": {"source": "a", "price_index": 0, "quantity_index": 1},
            "sequence_start": {"source": "u"}
        });
        rules[key] = value;
        NormalizationConfig {
            timestamp_encoding: TimestampEncoding::Milliseconds,
            quantity_encoding: QuantityEncoding::Base,
            target_schema: TargetSchema::Depth,
            rules,
        }
    };
    DepthProcessor::new(
        &[
            config("snapshot", "snapshot", json!({"type": "single_event"})),
            config(
                "delta",
                "update_semantics",
                json!({"type": "absolute_level", "zero_quantity": "delete",
                       "nonzero_quantity": "set"}),
            ),
        ],
        instrument(None),
        DepthContext {
            exchange: Exchange::Bybit,
            instrument_id: 1,
            symbol: "BTCUSDT".into(),
            stream_id: "depth".into(),
        },
        SequencePolicy::Consecutive,
    )
    .expect("valid rules")
}

fn depth_messages(messages: i64, levels: i64, seed: u64) -> DepthInput {
    let mut rng = Rng::new(seed);
    let side = |rng: &mut Rng, base: i64, zero: bool| -> Vec<Value> {
        // Distinct prices: one message may not name a price twice.
        let offset = rng.below(100) as i64;
        (0..levels)
            .map(|level| {
                let quantity = if zero { rng.below(5) } else { 1 + rng.below(5) };
                json!([
                    format!("{}.00", base + offset + level),
                    quantity.to_string()
                ])
            })
            .collect()
    };
    DepthInput {
        messages: (0..messages)
            .map(|index| {
                let first = index == 0;
                json!({
                    "type": if first { "snapshot" } else { "delta" },
                    "ts": 1000 + index,
                    "u": index + 1,
                    "b": side(&mut rng, 10_000, !first),
                    "a": side(&mut rng, 20_000, !first),
                })
            })
            .collect(),
    }
}

pub fn depth() -> Suite<DepthInput, DepthOutput> {
    spectra_suite! {
        id: "normalize.depth",
        contract: "normalize.depth.v1",
        description: "replay depth messages into a fresh book",
        unit: "message",
        reference: "standard" => |input: Arc<DepthInput>, _| {
            // A fresh book for every sample, built outside the measurement.
            let mut processor = depth_processor();
            Box::new(move || {
                let changes = input.messages.iter().map(|message| {
                    processor.process_record(message).expect("contiguous messages").len()
                }).collect();
                let side = |levels: &std::collections::BTreeMap<Decimal, spectra_book::BookLevel>| {
                    levels.iter().map(|(price, level)| (*price, level.quantity_base)).collect()
                };
                DepthOutput {
                    changes,
                    bids: side(processor.book().bids()),
                    asks: side(processor.book().asks()),
                }
            })
        },
        parameters: [
            ParameterSpec::integer("messages", 1_000, (1, 1_000_000), "including the snapshot"),
            ParameterSpec::integer("levels", 10, (1, 1_000), "levels per side per message"),
        ],
        workloads: [include_str!("../../../workloads/manifests/depth.generated.v1.toml")],
        generate: |params, seed| {
            Ok(depth_messages(params.int("messages"), params.int("levels"), seed))
        },
        equivalence: ("exact_state", |expected, actual| exact(expected, actual)),
        invariants: |input, output| {
            exact(&input.messages.len(), &output.changes.len())?;
            match output.bids.iter().chain(&output.asks)
                .find(|(_, quantity)| quantity.is_none_or(|q| q <= Decimal::ZERO))
            {
                Some(level) => Err(Mismatch::new("resting level", "positive quantity", level)),
                None => Ok(()),
            }
        },
        work: |input| Work {
            operations: input.messages.len() as u64,
            events: input.messages.len() as u64,
            bytes: input.messages.iter().map(|m| m.to_string().len() as u64).sum(),
        },
    }
}
