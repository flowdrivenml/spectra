//! Trade normalization and representation encoding.

use spectra_bench_support::{case, stateless};
use spectra_canonical_v1::TradeSide;
use std::{
    hash::{Hash, Hasher},
    sync::Arc,
};

use csv::ByteRecord;
use rust_decimal::Decimal;
use serde_json::json;
use spectra_bench_support::{
    Mismatch, ParameterSpec, Suite, Work, spectra_suite,
    verify::{exact, exact_sequence},
};
use spectra_canonical_v1::CanonicalProfile;
use spectra_canonical_v1::CompactProfile;
use spectra_canonical_v1::ContextTable;
use spectra_canonical_v1::DecimalProfile;
use spectra_canonical_v1::Exchange;
use spectra_canonical_v1::NumericContext;
use spectra_canonical_v1::StreamContext;
use spectra_canonical_v1::StreamKey;
use spectra_canonical_v1::TradeRecord;
use spectra_instruments::ContractKind;
use spectra_instruments::InstrumentKind;
use spectra_instruments::InstrumentSpec;
use spectra_instruments::QuantityEncoding;
use spectra_normalize::formats::trades::DecodedTrade;
use spectra_normalize::formats::trades::TradeContext;
use spectra_normalize::formats::trades::TradeProcessor;
use spectra_normalize::kernels::encode_trade;
use spectra_normalize::schema::NormalizationConfig;
use spectra_normalize::schema::TargetSchema;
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

/// Each record against its own text, split without the CSV or field decoders.
fn check(input: &TradeInput, output: &[DecodedTrade]) -> Result<(), Mismatch> {
    exact(&input.records.len(), &output.len())?;
    for (index, (line, trade)) in input.csv.lines().skip(1).zip(output).enumerate() {
        let mut fields = line.split(',');
        let mut field = || fields.next().unwrap_or_default();
        let expected = (
            field().parse::<i64>().ok().map(|ms| ms * 1_000_000),
            Decimal::from_str_exact(field()).ok(),
            Decimal::from_str_exact(field()).ok(),
            field() == "buy",
        );
        let actual = (
            Some(trade.event_timestamp_ns),
            Some(trade.price),
            trade.quantity.base,
            trade.side == TradeSide::Buy,
        );
        if expected != actual {
            return Err(Mismatch::new("trade", expected, actual).at(index));
        }
    }
    Ok(())
}

pub fn trade() -> Suite<TradeInput, Vec<DecodedTrade>> {
    spectra_suite! {
        id: "normalize.trade",
        contract: "normalize.trade.v1",
        description: "CSV records to normalized trade fields",
        level: "L1",
        unit: "record",
        reference: "standard" => case(
            |input: &Arc<TradeInput>, _| (Arc::clone(input), processor(&input.headers)),
            |(input, processor)| decode(input, processor),
        ),
        parameters: [rows()],
        workloads: [include_str!("../../../workloads/manifests/trade.generated.v1.toml")],
        generate: |params, seed| Ok(trade_input(params.int("rows"), seed)),
        equivalence: ("exact_event_sequence", |expected, actual| {
            exact_sequence(expected, actual)
        }),
        invariants: |input, output| check(input, output),
        work: row_work,
        estimate: |params| params.int("rows") as u64 * 256,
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
        level: "L1",
        unit: "trade",
        reference: "decimal" => stateless(|input: &Arc<Encoding>| {
            Encoded::Decimal(encode::<DecimalProfile>(input))
        }),
        candidates: ["compact_integer" => stateless(|input: &Arc<Encoding>| {
            Encoded::Compact(Arc::clone(input), encode::<CompactProfile>(input))
        })],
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
        // The logical values survive either representation unchanged.
        invariants: |input, output| {
            let expected: Vec<(i64, Decimal, Decimal)> = input.decoded.iter().map(|t| {
                (t.event_timestamp_ns, t.price, t.quantity.base.expect("base quantity"))
            }).collect();
            exact_sequence(&expected, &logical(output))
        },
        work: |input| row_work(&input.trades),
        estimate: |params| params.int("rows") as u64 * 512,
    }
}
