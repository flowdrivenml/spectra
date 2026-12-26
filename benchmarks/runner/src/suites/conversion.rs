//! Reference lookup and applying direct, inverse and multi-hop conversions.

use std::{
    hash::{Hash, Hasher},
    sync::Arc,
};

use num_bigint::BigInt;
use rust_decimal::Decimal;
use spectra_bench_support::{
    ParameterSpec, Suite, Work, case, spectra_suite, stateless, verify::exact_sequence,
};
use spectra_convert::ConversionDecimal;
use spectra_convert::ConversionGraph;
use spectra_convert::ReferenceInstrument;
use spectra_convert::apply_conversion;
use spectra_convert::evaluate_conversion_path;
use spectra_convert::evaluation::EvaluatedConversion;
use spectra_convert::reference::ReferenceKey;
use spectra_convert::reference::ReferenceObservation;
use spectra_convert::reference::ReferenceState;
use spectra_instruments::Currency;
use spectra_instruments::InstrumentIdentity;
use spectra_instruments::InstrumentKind;

use super::Rng;

fn value(mantissa: i64, scale: u32) -> ConversionDecimal {
    ConversionDecimal::from_decimal(Decimal::new(mantissa, scale)).expect("small decimal")
}

fn reference(rank: u32, base: &str, quote: &str) -> ReferenceInstrument {
    ReferenceInstrument {
        dataset_id: u64::from(rank),
        stream_rank: rank,
        stream_id: format!("{base}{quote}"),
        identity: InstrumentIdentity {
            exchange: "synthetic".into(),
            symbol: format!("{base}{quote}"),
            instrument_kind: InstrumentKind::Spot,
            contract_kind: None,
        },
        base_currency: Currency::new(base).expect("code"),
        quote_currency: Currency::new(quote).expect("code"),
    }
}

/// State with one observation per reference, and the chosen path evaluated at
/// `time`.
fn evaluate(path: &str, price: i64) -> EvaluatedConversion {
    let references = [reference(0, "BTC", "USDT"), reference(1, "USDT", "EUR")];
    let (from, to) = match path {
        "direct" => ("BTC", "USDT"),
        "inverse" => ("USDT", "BTC"),
        _ => ("EUR", "BTC"),
    };
    let graph = ConversionGraph::new(&references).expect("distinct streams");
    let paths = graph
        .find_paths(
            &Currency::new(from).expect("code"),
            &Currency::new(to).expect("code"),
            2,
        )
        .expect("positive hops");
    let mut state = ReferenceState::new();
    for r in &references {
        state
            .update(ReferenceObservation {
                dataset_id: r.dataset_id,
                stream_id: r.stream_id.clone(),
                key: ReferenceKey::new(1, r.stream_rank, 0, 0),
                price: value(price, 2),
            })
            .expect("positive price");
    }
    evaluate_conversion_path(&paths[0], &state, ReferenceKey::new(2, 9, 0, 0), 10)
        .expect("fresh references")
}

/// Rate of both generated references, in hundredths.
const PRICE: i64 = 9_999_997;

/// Scaled by 1e28 and rounded half to even, computed with big integers and the
/// path's definition, without the conversion kernel.
fn expected(input: &ApplyInput) -> Vec<String> {
    let price = BigInt::from(PRICE);
    let hundred = BigInt::from(100);
    let (numerator, denominator) = match input.path.as_str() {
        "direct" => (price, hundred),
        "inverse" => (hundred, price),
        _ => (&hundred * &hundred, &price * &price),
    };
    let scale = BigInt::from(10).pow(24);
    input
        .raw
        .iter()
        .map(|&raw| {
            let value = BigInt::from(raw) * &scale * &numerator;
            let mut quotient = &value / &denominator;
            let twice = (&value % &denominator) * 2;
            if twice > denominator || (twice == denominator && &quotient % 2 != BigInt::from(0)) {
                quotient += 1;
            }
            quotient.to_string()
        })
        .collect()
}

fn rounded(output: &[ConversionDecimal]) -> Vec<String> {
    output.iter().map(|v| v.mantissa().to_string()).collect()
}

pub struct ApplyInput {
    raw: Vec<i64>,
    path: String,
    values: Vec<ConversionDecimal>,
    conversion: EvaluatedConversion,
}

impl Hash for ApplyInput {
    fn hash<H: Hasher>(&self, state: &mut H) {
        self.raw.hash(state);
        self.path.hash(state);
    }
}

pub fn apply() -> Suite<ApplyInput, Vec<ConversionDecimal>> {
    spectra_suite! {
        id: "conversion.apply",
        contract: "conversion.rate.v1",
        description: "value prices along a prepared reference path",
        level: "L0",
        unit: "price",
        reference: "exact_rational" => stateless(|input: &ApplyInput| {
            input.values.iter().map(|&price| {
                apply_conversion(price, None, &input.conversion).expect("in range").0
            }).collect()
        }),
        parameters: [
            ParameterSpec::integer("values", 10_000, (1, 10_000_000), "prices"),
            ParameterSpec::choice("path", &["direct", "inverse", "multi_hop"], "reference path"),
        ],
        workloads: [
            include_str!("../../../workloads/manifests/conversion.direct.v1.toml"),
            include_str!("../../../workloads/manifests/conversion.inverse.v1.toml"),
            include_str!("../../../workloads/manifests/conversion.multihop.v1.toml"),
        ],
        generate: |params, seed| {
            let mut rng = Rng::new(seed);
            let raw: Vec<i64> = (0..params.int("values"))
                .map(|_| 1 + rng.below(100_000_000) as i64)
                .collect();
            let path = params.text("path").to_owned();
            Ok(ApplyInput {
                values: raw.iter().map(|&m| value(m, 4)).collect(),
                conversion: evaluate(&path, PRICE),
                raw,
                path,
            })
        },
        equivalence: ("exact", |expected, actual| exact_sequence(expected, actual)),
        invariants: |input, output| exact_sequence(&expected(input), &rounded(output)),
        work: |input| Work {
            operations: input.values.len() as u64,
            events: input.values.len() as u64,
            bytes: (input.values.len() * size_of::<ConversionDecimal>()) as u64,
        },
        estimate: |params| params.int("values") as u64 * 64,
    }
}

pub struct LookupInput {
    streams: u32,
    lookups: Vec<(u32, i64)>,
    state: ReferenceState,
}

impl Hash for LookupInput {
    fn hash<H: Hasher>(&self, state: &mut H) {
        self.streams.hash(state);
        self.lookups.hash(state);
    }
}

pub fn reference_lookup() -> Suite<LookupInput, Vec<bool>> {
    spectra_suite! {
        id: "conversion.reference_lookup",
        contract: "conversion.reference_selection.v1",
        description: "latest preceding observation of a reference stream",
        level: "L1",
        unit: "lookup",
        reference: "last_trade" => case(
            |input: &Arc<LookupInput>, _| {
                let names: Vec<String> = (0..input.streams).map(|s| format!("s{s}")).collect();
                (Arc::clone(input), names)
            },
            |(input, names)| {
                input.lookups.iter().map(|&(stream, time)| {
                    input.state
                        .evaluate(&names[stream as usize], ReferenceKey::new(time, u32::MAX, 0, 0), 500)
                        .is_ok()
                }).collect()
            },
        ),
        parameters: [
            ParameterSpec::integer("streams", 16, (1, 10_000), "reference streams"),
            ParameterSpec::integer("lookups", 10_000, (1, 10_000_000), "lookups"),
        ],
        workloads: [include_str!("../../../workloads/manifests/reference.generated.v1.toml")],
        generate: |params, seed| {
            let streams = params.int("streams") as u32;
            let mut rng = Rng::new(seed);
            let mut state = ReferenceState::new();
            for stream in 0..streams {
                state.update(ReferenceObservation {
                    dataset_id: u64::from(stream),
                    stream_id: format!("s{stream}"),
                    key: ReferenceKey::new(1_000, stream, 0, 0),
                    price: value(100, 0),
                }).map_err(|e| e.to_string())?;
            }
            let lookups = (0..params.int("lookups"))
                .map(|_| (rng.below(u64::from(streams)) as u32, rng.below(2_000) as i64))
                .collect();
            Ok(LookupInput { streams, lookups, state })
        },
        equivalence: ("exact", |expected, actual| exact_sequence(expected, actual)),
        // Nothing before the observation or past the staleness limit is usable.
        invariants: |input, output| {
            let expected: Vec<bool> = input.lookups.iter()
                .map(|&(_, time)| (1_000..=1_500).contains(&time))
                .collect();
            exact_sequence(&expected, output)
        },
        work: |input| Work {
            operations: input.lookups.len() as u64,
            events: input.lookups.len() as u64,
            bytes: (input.lookups.len() * size_of::<(u32, i64)>()) as u64,
        },
        estimate: |params| {
            params.int("lookups") as u64 * 16 + params.int("streams") as u64 * 256
        },
    }
}
