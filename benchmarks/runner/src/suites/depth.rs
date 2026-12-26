//! Depth normalization.

use spectra_bench_support::case;
use std::{
    hash::{Hash, Hasher},
    sync::Arc,
};

use rust_decimal::Decimal;
use serde_json::{Value, json};
use spectra_bench_support::{
    Mismatch, ParameterSpec, Suite, Work, spectra_suite,
    verify::{exact, exact_sequence},
};
use spectra_book::SequencePolicy;
use spectra_canonical_v1::Exchange;
use spectra_instruments::ContractKind;
use spectra_instruments::InstrumentKind;
use spectra_instruments::InstrumentSpec;
use spectra_instruments::QuantityEncoding;
use spectra_normalize::formats::depth::DepthContext;
use spectra_normalize::formats::depth::DepthProcessor;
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

/// The final book replayed from the raw messages into two plain maps.
fn check(input: &DepthInput, output: &DepthOutput) -> Result<(), Mismatch> {
    exact(&input.messages.len(), &output.changes.len())?;
    for (side, actual) in [("b", &output.bids), ("a", &output.asks)] {
        let mut book = std::collections::BTreeMap::new();
        for message in &input.messages {
            for level in message[side].as_array().into_iter().flatten() {
                let number = |i: usize| {
                    level[i]
                        .as_str()
                        .and_then(|s| Decimal::from_str_exact(s).ok())
                };
                let (Some(price), Some(quantity)) = (number(0), number(1)) else {
                    return Err(Mismatch::new("level", "two decimals", level));
                };
                if quantity.is_zero() {
                    book.remove(&price);
                } else {
                    book.insert(price, Some(quantity));
                }
            }
        }
        exact_sequence(&book.into_iter().collect::<Vec<_>>(), actual)?;
    }
    Ok(())
}

pub fn depth() -> Suite<DepthInput, DepthOutput> {
    spectra_suite! {
        id: "normalize.depth",
        contract: "normalize.depth.v1",
        description: "replay depth messages into a fresh book",
        level: "L2",
        unit: "message",
        reference: "standard" => case(
            // A fresh book for every sample, built and dropped outside the measurement.
            |input: &Arc<DepthInput>, _| (Arc::clone(input), depth_processor()),
            |(input, processor)| {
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
            },
        ),
        parameters: [
            ParameterSpec::integer("messages", 1_000, (1, 1_000_000), "including the snapshot"),
            ParameterSpec::integer("levels", 10, (1, 1_000), "levels per side per message"),
        ],
        workloads: [include_str!("../../../workloads/manifests/depth.generated.v1.toml")],
        generate: |params, seed| {
            Ok(depth_messages(params.int("messages"), params.int("levels"), seed))
        },
        equivalence: ("exact_state", |expected, actual| exact(expected, actual)),
        invariants: |input, output| check(input, output),
        work: |input| Work {
            operations: input.messages.len() as u64,
            events: input.messages.len() as u64,
            bytes: input.messages.iter().map(|m| m.to_string().len() as u64).sum(),
        },
        estimate: |params| {
            (params.int("messages") as u64)
                .saturating_mul(params.int("levels") as u64)
                .saturating_mul(256)
        },
    }
}
