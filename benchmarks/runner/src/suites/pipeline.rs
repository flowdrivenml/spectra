//! The in-memory pipeline, called directly and through the registry.

use std::{
    hash::{Hash, Hasher},
    sync::Arc,
};

use rust_decimal::Decimal;
use spectra_bench_support::{
    BoxedCase, Mismatch, ParameterSpec, Suite, Work, case, spectra_suite, stateless,
    verify::exact_sequence,
};
use spectra_canonical_v1::ContextTable;
use spectra_canonical_v1::DecimalProfile;
use spectra_canonical_v1::Exchange;
use spectra_canonical_v1::NumericContext;
use spectra_canonical_v1::StreamContext;
use spectra_canonical_v1::TradeSide;
use spectra_instruments::InstrumentKind;
use spectra_instruments::InstrumentSpec;
use spectra_instruments::QuantityEncoding;
use spectra_merge::BinaryHeapSelector;
use spectra_normalize::formats::trades::DecodedTrade;
use spectra_normalize::schema::NormalizedQuantity;
use spectra_pipeline::Observation;
use spectra_pipeline::Payload;
use spectra_pipeline::PipelineInput;
use spectra_pipeline::SourceEvent;
use spectra_pipeline::run;
use spectra_registry::ComponentConfig;
use spectra_registry::Registry;

use super::Rng;

pub struct Input {
    pipeline: PipelineInput,
    identity: Vec<(i64, i64)>,
}

impl Hash for Input {
    fn hash<H: Hasher>(&self, state: &mut H) {
        self.identity.hash(state);
    }
}

fn generate(streams: i64, events: i64, seed: u64) -> Result<Input, String> {
    let mut rng = Rng::new(seed);
    let mut contexts = ContextTable::default();
    let mut lists = Vec::new();
    let mut identity = Vec::new();
    for stream in 0..streams {
        contexts
            .register(StreamContext {
                exchange: Exchange::Bybit,
                instrument_id: stream + 1,
                symbol: format!("S{stream}"),
                stream_id: format!("s{stream}"),
                base_currency: "BTC".into(),
                quote_currency: "USDT".into(),
                numeric: NumericContext {
                    spec: InstrumentSpec {
                        instrument_kind: InstrumentKind::Spot,
                        contract_kind: None,
                        tick_size: Decimal::new(1, 2),
                        contract_value: None,
                        contract_value_asset: None,
                    },
                    revision: 1,
                    unit: QuantityEncoding::Base,
                    lot_size: Some(Decimal::new(1, 3)),
                    effective: None,
                },
            })
            .map_err(|e| e.to_string())?;
        let mut time = 0;
        lists.push(
            (0..events)
                .map(|_| {
                    time += 1 + rng.below(100) as i64;
                    let price = 1 + rng.below(1_000_000) as i64;
                    identity.push((time, price));
                    SourceEvent::Trade(DecodedTrade {
                        event_timestamp_ns: time,
                        system_timestamp_ns: None,
                        price: Decimal::new(price, 2),
                        quantity: NormalizedQuantity::new(Some(Decimal::ONE), None, None),
                        side: TradeSide::Buy,
                        trade_id: None,
                        sequence: None,
                        is_rpi: None,
                    })
                })
                .collect(),
        );
    }
    Ok(Input {
        pipeline: PipelineInput {
            contexts,
            streams: lists,
            references: vec![],
        },
        identity,
    })
}

/// Selection happens while preparing, outside the measured loop.
fn registry(config: &'static str) -> BoxedCase<Input, Vec<Observation>> {
    case(
        move |input: &Arc<Input>, _| {
            let pipeline = ComponentConfig::parse(config)
                .and_then(|c| c.plan(&Registry::builtin()?))
                .and_then(spectra_registry::Plan::prepare)
                .expect("built-in selection");
            (Arc::clone(input), pipeline)
        },
        |(input, pipeline)| {
            let mut output = Vec::new();
            pipeline
                .run(&input.pipeline, &mut |o| output.push(o))
                .expect("valid input");
            output
        },
    )
}

/// The generated trades in (time, stream) order are what must come out.
fn check(input: &Input, output: &[Observation]) -> Result<(), Mismatch> {
    let mut expected: Vec<(i64, u32, Decimal)> = input
        .pipeline
        .streams
        .iter()
        .enumerate()
        .flat_map(|(stream, events)| {
            events.iter().filter_map(move |event| match event {
                SourceEvent::Trade(trade) => {
                    Some((trade.event_timestamp_ns, stream as u32, trade.price))
                }
                SourceEvent::Depth { .. } => None,
            })
        })
        .collect();
    expected.sort_by_key(|&(time, stream, _)| (time, stream));
    let actual: Vec<(i64, u32, Decimal)> = output
        .iter()
        .filter_map(|o| match o.payload {
            Payload::Trade { price, .. } => Some((o.event_timestamp_ns, o.stream.0, price)),
            Payload::Depth { .. } => None,
        })
        .collect();
    exact_sequence(&expected, &actual)
}

pub fn suite() -> Suite<Input, Vec<Observation>> {
    spectra_suite! {
        id: "pipeline.in_memory",
        contract: "pipeline.in_memory.v1",
        description: "encode, merge and decode trades in memory",
        level: "L3",
        unit: "event",
        reference: "direct" => stateless(|input: &Input| {
            let mut output = Vec::new();
            run::<DecimalProfile, BinaryHeapSelector>(&input.pipeline, None, |o| output.push(o))
                .expect("valid input");
            output
        }),
        candidates: [
            "registry" => registry(""),
            "registry_compact" => registry("[canonical]\nprofile='compact_integer'"),
        ],
        parameters: [
            ParameterSpec::integer("streams", 8, (1, 4096), "sources"),
            ParameterSpec::integer("events_per_stream", 1_000, (0, 1_000_000), "trades in each"),
        ],
        workloads: [include_str!("../../../workloads/manifests/pipeline.generated.v1.toml")],
        generate: |params, seed| {
            generate(params.int("streams"), params.int("events_per_stream"), seed)
        },
        equivalence: ("semantic_decimal_values", |expected, actual| {
            exact_sequence(expected, actual)
        }),
        invariants: |input, output| check(input, output),
        work: |input| {
            let events = input.identity.len() as u64;
            Work { operations: events, events, bytes: events * size_of::<DecodedTrade>() as u64 }
        },
        estimate: |params| {
            (params.int("streams") as u64)
                .saturating_mul(params.int("events_per_stream") as u64)
                .saturating_mul(256)
        },
    }
}
