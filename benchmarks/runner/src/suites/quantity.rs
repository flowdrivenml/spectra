//! Quantity normalization.

use spectra_bench_support::case;
use std::{hash::Hash, sync::Arc};

use rust_decimal::Decimal;
use spectra_bench_support::{
    Mismatch, ParameterSpec, Suite, Work, spectra_suite,
    verify::{exact, exact_sequence},
};
use spectra_instruments::ContractKind;
use spectra_instruments::InstrumentKind;
use spectra_instruments::InstrumentSpec;
use spectra_instruments::QuantityEncoding;
use spectra_normalize::schema::normalize_quantity;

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

/// The definitions of the denominations: quote is base times price, a linear
/// contract is 0.1 base and an inverse contract 0.1 quote. Divided values are
/// checked by multiplying back.
fn check(input: &QuantityInput, output: &Quantities) -> Result<(), Mismatch> {
    exact(&input.values.len(), &output.len())?;
    let contract = Decimal::new(1, 1);
    let close = |a: Decimal, b: Decimal| (a - b).abs() <= Decimal::new(1, 18);
    for (index, (&(quantity, price), &(base, quote, contracts))) in
        input.values.iter().zip(output).enumerate()
    {
        let (Some(base), Some(quote)) = (base, quote) else {
            return Err(Mismatch::new("denominations", "base and quote", (base, quote)).at(index));
        };
        let holds = match input.encoding.as_str() {
            "base" => base == quantity && quote == quantity * price,
            "quote" => quote == quantity && close(base * price, quantity),
            "linear" => {
                contracts == Some(quantity) && base == quantity * contract && quote == base * price
            }
            _ => {
                contracts == Some(quantity)
                    && quote == quantity * contract
                    && close(base * price, quote)
            }
        };
        if !holds {
            return Err(Mismatch::new("quantity", (quantity, price), (base, quote)).at(index));
        }
    }
    Ok(())
}

pub fn quantity() -> Suite<QuantityInput, Quantities> {
    spectra_suite! {
        id: "normalize.quantity",
        contract: "normalize.quantity.v1",
        description: "one source quantity to base, quote and contracts",
        level: "L0",
        unit: "quantity",
        reference: "standard" => case(
            |input: &Arc<QuantityInput>, _| {
                let (encoding, kind) = match input.encoding.as_str() {
                    "base" => (QuantityEncoding::Base, None),
                    "quote" => (QuantityEncoding::Quote, None),
                    "linear" => (QuantityEncoding::Contracts, Some(ContractKind::Linear)),
                    _ => (QuantityEncoding::Contracts, Some(ContractKind::Inverse)),
                };
                (Arc::clone(input), encoding, instrument(kind))
            },
            |(input, encoding, spec)| {
                input.values.iter().map(|&(quantity, price)| {
                    let q = normalize_quantity(quantity, price, *encoding, spec)
                        .expect("generated values are positive");
                    (q.base, q.quote, q.contracts)
                }).collect()
            },
        ),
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
        invariants: |input, output| check(input, output),
        work: |input| Work {
            operations: input.values.len() as u64,
            events: input.values.len() as u64,
            bytes: (input.values.len() * size_of::<(Decimal, Decimal)>()) as u64,
        },
        estimate: |params| params.int("values") as u64 * 128,
    }
}
