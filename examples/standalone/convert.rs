//! Conversion alone: value a BTC price in USDT from a strictly earlier trade.
//! `cargo run -p spectra-examples --example convert`

use spectra_convert::{
    ConversionDecimal, ConversionGraph, ReferenceInstrument, apply_conversion,
    evaluate_conversion_path,
    reference::{ReferenceKey, ReferenceObservation, ReferenceState},
};
use spectra_instruments::{Currency, InstrumentIdentity, InstrumentKind};

fn value(text: &str) -> ConversionDecimal {
    ConversionDecimal::from_decimal(text.parse().expect("decimal")).expect("in range")
}

fn main() {
    let currency = |code: &str| Currency::new(code).expect("currency");
    let reference = ReferenceInstrument {
        dataset_id: 0,
        stream_rank: 0,
        stream_id: "BTCUSDT".into(),
        identity: InstrumentIdentity {
            exchange: "example".into(),
            symbol: "BTCUSDT".into(),
            instrument_kind: InstrumentKind::Spot,
            contract_kind: None,
        },
        base_currency: currency("BTC"),
        quote_currency: currency("USDT"),
    };
    let graph = ConversionGraph::new(&[reference]).expect("one stream");
    let paths = graph
        .find_paths(&currency("BTC"), &currency("USDT"), 1)
        .expect("positive hops");
    let mut state = ReferenceState::new();
    state
        .update(ReferenceObservation {
            dataset_id: 0,
            stream_id: "BTCUSDT".into(),
            key: ReferenceKey::new(1_000, 0, 0, 0),
            price: value("100000"),
        })
        .expect("positive price");
    let at =
        |time| evaluate_conversion_path(&paths[0], &state, ReferenceKey::new(time, 1, 0, 0), 500);
    // Not at the same key, and not once stale.
    assert!(at(999).is_err() && at(1_501).is_err());
    let conversion = at(1_200).expect("fresh reference");
    let (price, _) = apply_conversion(value("0.04"), None, &conversion).expect("in range");
    assert_eq!(price, value("4000"));
    println!("0.04 BTC is {} USDT (scaled by 1e28)", price.mantissa());
}
