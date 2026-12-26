//! Normalization alone: one source quantity into every denomination.
//! `cargo run -p spectra-examples --example normalize`

use spectra_instruments::{InstrumentKind, InstrumentSpec, QuantityEncoding};
use spectra_normalize::schema::normalize_quantity;

fn main() {
    let spot = InstrumentSpec {
        instrument_kind: InstrumentKind::Spot,
        contract_kind: None,
        tick_size: "0.01".parse().expect("decimal"),
        contract_value: None,
        contract_value_asset: None,
    };
    let quantity = normalize_quantity(
        "0.5".parse().expect("decimal"),
        "100000".parse().expect("decimal"),
        QuantityEncoding::Base,
        &spot,
    )
    .expect("positive values");
    assert_eq!(quantity.quote, Some("50000.0".parse().expect("decimal")));
    println!("{quantity:?}");
}
