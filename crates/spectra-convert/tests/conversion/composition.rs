//! Temporal validity and exactness of the reusable conversion API.
use rust_decimal::Decimal;
use spectra_convert::ConversionDecimal;
use spectra_convert::ConversionGraph;
use spectra_convert::ReferenceInstrument;
use spectra_convert::apply_conversion;
use spectra_convert::evaluate_conversion_path;
use spectra_convert::evaluation::ConversionUnavailable;
use spectra_convert::reference::ReferenceKey;
use spectra_convert::reference::ReferenceObservation;
use spectra_convert::reference::ReferenceState;
use spectra_instruments::Currency;
use spectra_instruments::InstrumentIdentity;
use spectra_instruments::InstrumentKind;

fn reference(rank: u32, stream_id: &str, base: &str, quote: &str) -> ReferenceInstrument {
    ReferenceInstrument {
        dataset_id: u64::from(rank),
        stream_rank: rank,
        stream_id: stream_id.into(),
        identity: InstrumentIdentity {
            exchange: "x".into(),
            symbol: stream_id.into(),
            instrument_kind: InstrumentKind::Spot,
            contract_kind: None,
        },
        base_currency: Currency::new(base).unwrap(),
        quote_currency: Currency::new(quote).unwrap(),
    }
}

fn value(text: &str) -> ConversionDecimal {
    ConversionDecimal::from_decimal(text.parse::<Decimal>().unwrap()).unwrap()
}

fn observe(state: &mut ReferenceState, rank: u32, stream_id: &str, time: i64, price: &str) {
    state
        .update(ReferenceObservation {
            dataset_id: u64::from(rank),
            stream_id: stream_id.into(),
            key: ReferenceKey::new(time, rank, 0, 0),
            price: value(price),
        })
        .unwrap();
}

#[test]
fn a_future_or_stale_reference_is_never_used() {
    let graph = ConversionGraph::new(&[reference(0, "btc", "BTC", "USDT")]).unwrap();
    let btc = Currency::new("BTC").unwrap();
    let usdt = Currency::new("USDT").unwrap();
    let path = &graph.find_paths(&btc, &usdt, 1).unwrap()[0];
    let mut state = ReferenceState::new();
    let at = |time| ReferenceKey::new(time, 9, 0, 0);
    let evaluate =
        |state: &ReferenceState, time| evaluate_conversion_path(path, state, at(time), 50);
    assert!(matches!(
        evaluate(&state, 110),
        Err(ConversionUnavailable::MissingReference(_))
    ));
    observe(&mut state, 0, "btc", 120, "100");
    assert!(matches!(
        evaluate(&state, 110),
        Err(ConversionUnavailable::FutureReference(_))
    ));
    assert!(evaluate(&state, 130).is_ok());
    assert!(matches!(
        evaluate(&state, 171),
        Err(ConversionUnavailable::StaleReference(_))
    ));
}

#[test]
fn inverse_and_multi_hop_apply_the_exact_ratio() {
    let graph = ConversionGraph::new(&[
        reference(0, "eurusd", "EUR", "USD"),
        reference(1, "usdjpy", "USD", "JPY"),
    ])
    .unwrap();
    let jpy = Currency::new("JPY").unwrap();
    let eur = Currency::new("EUR").unwrap();
    let path = &graph.find_paths(&jpy, &eur, 2).unwrap()[0];
    assert_eq!(path.hops(), 2);
    let mut state = ReferenceState::new();
    observe(&mut state, 0, "eurusd", 1, "3");
    observe(&mut state, 1, "usdjpy", 1, "1");
    let conversion =
        evaluate_conversion_path(path, &state, ReferenceKey::new(2, 9, 0, 0), 10).unwrap();
    // 1/3 is not representable; three units must still come back as exactly one.
    let (converted, quote) = apply_conversion(value("3"), Some(value("6")), &conversion).unwrap();
    assert_eq!(converted, value("1"));
    assert_eq!(quote, Some(value("2")));
}
