//! The in-memory pipeline, called directly and through the registry.

use std::{
    hash::{Hash, Hasher},
    sync::Arc,
};

use rust_decimal::Decimal;
use spectra::{
    domain::{
        canonical::{
            ContextTable, DecimalProfile, Exchange, NumericContext, StreamContext, TradeSide,
        },
        instrument::{InstrumentKind, InstrumentSpec},
    },
    formats::trades::DecodedTrade,
    merge::heads::BinaryHeapSelector,
    normalize::schema::{NormalizedQuantity, QuantityEncoding},
    pipeline::{Observation, PipelineInput, SourceEvent, run},
    registry::{ComponentConfig, Registry},
};
use spectra_bench_support::{ParameterSpec, Suite, Work, spectra_suite, verify::exact_sequence};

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

fn registry(input: Arc<Input>, config: &str) -> spectra_bench_support::Run<Vec<Observation>> {
    // Selection happens once, before the measured loop.
    let pipeline = ComponentConfig::parse(config)
        .and_then(|c| c.plan(&Registry::builtin()?))
        .and_then(spectra::registry::Plan::prepare)
        .expect("built-in selection");
    Box::new(move || {
        let mut output = Vec::new();
        pipeline
            .run(&input.pipeline, &mut |o| output.push(o))
            .expect("valid input");
        output
    })
}

pub fn suite() -> Suite<Input, Vec<Observation>> {
    spectra_suite! {
        id: "pipeline.in_memory",
        contract: "pipeline.in_memory.v1",
        description: "encode, merge and decode trades in memory",
        unit: "event",
        reference: "direct" => |input: Arc<Input>, _| {
            Box::new(move || {
                let mut output = Vec::new();
                run::<DecimalProfile, BinaryHeapSelector>(&input.pipeline, None, |o| output.push(o))
                    .expect("valid input");
                output
            })
        },
        candidates: [
            "registry" => |input, _| registry(input, ""),
            "registry_compact" => |input, _| {
                registry(input, "[canonical]\nprofile='compact_integer'")
            },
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
        invariants: |input, output| {
            spectra_bench_support::verify::exact(&input.identity.len(), &output.len())
        },
        work: |input| {
            let events = input.identity.len() as u64;
            Work { operations: events, events, bytes: events * size_of::<DecodedTrade>() as u64 }
        },
    }
}
