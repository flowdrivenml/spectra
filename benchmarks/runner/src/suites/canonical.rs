//! The canonical numerical profiles on the same trades.
//!
//! Prices are whole ticks of 0.1 and quantities whole lots of 0.001, small
//! enough for every profile, including 32-bit counts.

use std::sync::Arc;

use rust_decimal::Decimal;
use spectra_bench_support::{
    Mismatch, ParameterSpec, Suite, Work, case, spectra_suite,
    verify::{Tolerance, exact},
};
use spectra_canonical::batch::TradeColumns;
use spectra_canonical::events::{Side, Trade, TradeFlags};
use spectra_canonical::{
    CompactProfile, DecimalProfile, Exact, Increments, LightProfile, Price, Profile, Quantity,
    Repr, ResearchProfile, Scales, Time,
};

use super::Rng;

/// Price in ticks and quantity in lots.
type Input = Vec<(u32, u32)>;
type Columns<P> = TradeColumns<P, Time>;

fn scales<P: Profile>() -> Scales<P> {
    let tick = Exact::new(1, 1).expect("valid");
    let lot = Exact::new(1, 3).expect("valid");
    Scales::new(&Increments::new(tick, Some(lot)).expect("positive")).expect("increments")
}

fn source(ticks: u32, lots: u32) -> (Exact, Exact) {
    (
        Exact::new(ticks.into(), 1).expect("valid"),
        Exact::new(lots.into(), 3).expect("valid"),
    )
}

fn generate(count: i64, seed: u64) -> Input {
    let mut rng = Rng::new(seed);
    (0..count)
        .map(|_| {
            (
                1 + rng.below(1_000_000) as u32,
                1 + rng.below(100_000) as u32,
            )
        })
        .collect()
}

fn encode_into<P: Profile>(input: &[(u32, u32)], scales: &Scales<P>, out: &mut Columns<P>) {
    for &(ticks, lots) in input {
        let (price, quantity) = source(ticks, lots);
        out.push(Trade {
            header: Time::default(),
            price: Price::encode(price, &scales.price).expect("in range"),
            quantity: Quantity::encode(quantity, &scales.quantity).expect("in range"),
            side: Side::Buy,
            flags: TradeFlags::UNKNOWN,
            ext: (),
        });
    }
}

/// Encode, store in columns, decode.
fn round_trip<P: Profile>(input: &[(u32, u32)], out: &mut Columns<P>) -> Vec<(Exact, Exact)> {
    let scales = scales::<P>();
    out.clear();
    encode_into(input, &scales, out);
    out.prices()
        .iter()
        .zip(out.quantities())
        .map(|(price, quantity)| {
            (
                price.decode(&scales.price).expect("stored"),
                quantity.decode(&scales.quantity).expect("stored"),
            )
        })
        .collect()
}

macro_rules! round_trip {
    ($profile:ty) => {
        case(
            |input: &Arc<Input>, _| {
                let columns = Columns::<$profile>::with_capacity(input.len());
                (Arc::clone(input), columns)
            },
            |(input, columns)| round_trip::<$profile>(input, columns),
        )
    };
}

pub fn encode() -> Suite<Input, Vec<(Exact, Exact)>> {
    spectra_suite! {
        id: "canonical.encode",
        contract: "canonical.encode.v1",
        description: "exact values into profile columns and back",
        level: "L1",
        unit: "trade",
        reference: "decimal" => round_trip!(DecimalProfile),
        candidates: [
            "compact" => round_trip!(CompactProfile),
            "lightweight" => round_trip!(LightProfile),
            "research" => round_trip!(ResearchProfile),
        ],
        parameters: [ParameterSpec::integer("trades", 10_000, (1, 10_000_000), "trades")],
        workloads: [include_str!("../../../workloads/manifests/canonical.encode.v1.toml")],
        generate: |params, seed| Ok(generate(params.int("trades"), seed)),
        equivalence: ("exact", |expected, actual| exact(expected, actual)),
        invariants: |input, output| {
            let expected: Vec<_> = input.iter().map(|&(t, l)| source(t, l)).collect();
            exact(&expected, output)
        },
        work: |input| Work {
            operations: input.len() as u64,
            events: input.len() as u64,
            bytes: (input.len() * size_of::<(u32, u32)>()) as u64,
        },
        estimate: |params| params.int("trades") as u64 * 256,
    }
}

/// Total quantity and total notional in natural units.
type Totals = (f64, f64);

/// The research profile rounds, so totals are compared with a tolerance.
fn close(expected: f64, actual: f64) -> Result<(), Mismatch> {
    let tolerance = Tolerance {
        absolute: 0.0,
        relative: 1e-9,
        nan_equals_nan: false,
    };
    tolerance
        .close(expected, actual)
        .then_some(())
        .ok_or_else(|| Mismatch::new("total", expected, actual))
}

fn number(value: impl ToString) -> f64 {
    value.to_string().parse().expect("a decimal number")
}

/// Columns built once, outside the measurement.
fn prepared<P: Profile>(input: &[(u32, u32)]) -> Columns<P> {
    let mut columns = Columns::<P>::with_capacity(input.len());
    encode_into(input, &scales::<P>(), &mut columns);
    columns
}

fn totals<P: Profile, N: Default>(
    columns: &Columns<P>,
    notional: impl Fn(N, P::Price, P::Quantity) -> N,
) -> (<P::Quantity as Repr>::Sum, N) {
    let quantity = columns
        .quantities()
        .iter()
        .try_fold(Default::default(), |sum, q| {
            P::Quantity::accumulate(sum, q.0)
        })
        .expect("in range");
    let prices = columns.prices().iter().zip(columns.quantities());
    (
        quantity,
        prices.fold(N::default(), |sum, (p, q)| notional(sum, p.0, q.0)),
    )
}

/// Integer counts: quantity in lots, notional in tick-lots.
fn counted(quantity: i128, notional: i128) -> Totals {
    let scaled = |count, places| number(Exact::new(count, places).expect("valid"));
    (scaled(quantity, 3), scaled(notional, 4))
}

macro_rules! accumulate {
    ($profile:ty, $notional:expr, $finish:expr) => {
        case(
            |input: &Arc<Input>, _| prepared::<$profile>(input),
            |columns| {
                let (quantity, notional) = totals::<$profile, _>(columns, $notional);
                $finish(quantity, notional)
            },
        )
    };
}

pub fn accumulate() -> Suite<Input, Totals> {
    spectra_suite! {
        id: "canonical.accumulate",
        contract: "canonical.accumulate.v1",
        description: "quantity and notional totals over encoded columns",
        level: "L1",
        unit: "trade",
        reference: "decimal" => accumulate!(
            DecimalProfile,
            |sum: Decimal, p: Decimal, q: Decimal| sum + p * q,
            |q: Decimal, n: Decimal| (number(q), number(n))
        ),
        candidates: [
            "compact" => accumulate!(
                CompactProfile,
                |sum: i128, p: i64, q: i64| sum + i128::from(p) * i128::from(q),
                counted
            ),
            "lightweight" => accumulate!(
                LightProfile,
                |sum: i128, p: i32, q: i32| sum + i128::from(p) * i128::from(q),
                |q: i64, n| counted(q.into(), n)
            ),
            "research" => accumulate!(
                ResearchProfile,
                |sum: f64, p: f64, q: f64| sum + p * q,
                |q: f64, n: f64| (q, n)
            ),
        ],
        parameters: [ParameterSpec::integer("trades", 10_000, (1, 10_000_000), "trades")],
        workloads: [include_str!("../../../workloads/manifests/canonical.accumulate.v1.toml")],
        generate: |params, seed| Ok(generate(params.int("trades"), seed)),
        equivalence: ("relative 1e-9", |expected: &Totals, actual: &Totals| {
            close(expected.0, actual.0)?;
            close(expected.1, actual.1)
        }),
        invariants: |input, output| {
            let quantity: u64 = input.iter().map(|&(_, l)| u64::from(l)).sum();
            close(quantity as f64 / 1000.0, output.0)
        },
        work: |input| Work {
            operations: input.len() as u64,
            events: input.len() as u64,
            bytes: (input.len() * size_of::<(u32, u32)>()) as u64,
        },
        estimate: |params| params.int("trades") as u64 * 256,
    }
}
