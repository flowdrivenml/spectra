//! Example of a stateless operation: price text to integer units of 1e-8.

use rust_decimal::Decimal;
use sha2::{Digest, Sha256};
use spectra_bench_support::{
    Mismatch, ParameterSpec, Params, Suite, Work, spectra_suite, stateless,
    suite::hex,
    verify::{exact, exact_sequence},
};
use spectra_canonical_v1::RepresentationError;
use spectra_canonical_v1::exact_count;
use spectra_numerics::parse_decimal;
use spectra_numerics::parse_fixed;

use super::Rng;

const SCALE: u32 = 8;

fn decimal_exact(text: &str) -> Option<i64> {
    let value = parse_decimal(text.as_bytes(), "price").ok()?;
    exact_count(
        value,
        Decimal::new(1, SCALE),
        RepresentationError::NotOnTick,
    )
    .ok()
}

fn fixed_point(text: &str) -> Option<i64> {
    parse_fixed(text.as_bytes(), SCALE, "price").ok()
}

/// The expected units of a `whole.hh` price; `None` for other shapes.
fn by_digits(text: &str) -> Option<i64> {
    let (whole, hundredths) = text.split_once('.')?;
    (hundredths.len() == 2).then_some(())?;
    Some(whole.parse::<i64>().ok()? * 100_000_000 + hundredths.parse::<i64>().ok()? * 1_000_000)
}

/// Generated prices, or one price per line of a recorded file.
fn generate(params: &Params, seed: u64) -> Result<Vec<String>, String> {
    let path = params.text("path");
    if !path.is_empty() {
        let bytes = std::fs::read(path).map_err(|e| format!("cannot read recorded input: {e}"))?;
        let expected = params.text("sha256");
        if !expected.is_empty() && hex(&Sha256::digest(&bytes)) != expected {
            return Err("recorded input does not match its sha256".into());
        }
        let text = String::from_utf8(bytes).map_err(|e| e.to_string())?;
        return Ok(text.lines().map(str::to_owned).collect());
    }
    let mut rng = Rng::new(seed);
    Ok((0..params.int("prices"))
        .map(|_| format!("{}.{:02}", rng.below(100_000), rng.below(100)))
        .collect())
}

pub fn suite() -> Suite<Vec<String>, Vec<Option<i64>>> {
    spectra_suite! {
        id: "decode.price",
        contract: "decode.number.v1",
        description: "price text to integer units of 1e-8",
        level: "L0",
        unit: "price",
        reference: "decimal_exact" => stateless(|input: &Vec<String>| {
            input.iter().map(|text| decimal_exact(text)).collect()
        }),
        candidates: ["fixed_point" => stateless(|input: &Vec<String>| {
            input.iter().map(|text| fixed_point(text)).collect()
        })],
        parameters: [
            ParameterSpec::integer("prices", 10_000, (0, 10_000_000), "generated values"),
            ParameterSpec::text("path", "recorded file, one price per line"),
            ParameterSpec::text("sha256", "expected digest of the recorded file"),
        ],
        workloads: [include_str!("../../../workloads/manifests/decode.generated.v1.toml")],
        generate: generate,
        equivalence: ("exact", |expected, actual| exact_sequence(expected, actual)),
        invariants: |input, output| {
            exact(&input.len(), &output.len())?;
            // Independent of both parsers: split at the point and scale.
            let expected: Vec<Option<i64>> = input.iter().map(|text| by_digits(text)).collect();
            match expected.iter().zip(output).position(|(e, o)| e.is_some() && e != o) {
                Some(index) => Err(Mismatch::new("value", expected[index], output[index]).at(index)),
                None => Ok(()),
            }
        },
        work: |input| Work {
            operations: input.len() as u64,
            events: input.len() as u64,
            bytes: input.iter().map(|text| text.len() as u64).sum(),
        },
        estimate: |params| params.int("prices") as u64 * 48,
    }
}
