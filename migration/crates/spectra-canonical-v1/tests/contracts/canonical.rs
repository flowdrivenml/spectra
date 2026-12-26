//! Exact representation conversion: round trips and every rejection.
use rust_decimal::Decimal;
use spectra_canonical_v1::CanonicalProfile;
use spectra_canonical_v1::CompactProfile;
use spectra_canonical_v1::ContextTable;
use spectra_canonical_v1::DecimalProfile;
use spectra_canonical_v1::Exchange;
use spectra_canonical_v1::NumericContext;
use spectra_canonical_v1::RepresentationError as Error;
use spectra_canonical_v1::StreamContext;
use spectra_instruments::InstrumentKind;
use spectra_instruments::InstrumentSpec;
use spectra_instruments::QuantityEncoding;
use spectra_numerics::parse_decimal;
use spectra_numerics::parse_fixed;

fn decimal(text: &str) -> Decimal {
    parse_decimal(text.as_bytes(), "test").unwrap()
}

fn context(tick: &str, lot: Option<&str>) -> NumericContext {
    NumericContext {
        spec: InstrumentSpec {
            instrument_kind: InstrumentKind::Spot,
            contract_kind: None,
            tick_size: decimal(tick),
            contract_value: None,
            contract_value_asset: None,
        },
        revision: 1,
        unit: QuantityEncoding::Base,
        lot_size: lot.map(decimal),
        effective: None,
    }
}

#[test]
fn exact_round_trips_including_zero_negative_zero_and_exponents() {
    let context = context("0.05", Some("0.001"));
    let price = CompactProfile::encode_price(decimal("100.25"), &context).unwrap();
    assert_eq!(price.0, 2005);
    assert_eq!(
        CompactProfile::decode_price(price, &context).unwrap(),
        decimal("100.25")
    );
    for (text, lots) in [("0", 0), ("-0", 0), ("1.5e-2", 15), ("2", 2000)] {
        let value = CompactProfile::encode_quantity(decimal(text), &context).unwrap();
        assert_eq!(value.0, lots, "{text}");
    }
    assert_eq!(
        DecimalProfile::encode_price(decimal("100.26"), &context).unwrap(),
        decimal("100.26")
    );
}

#[test]
fn values_off_the_grid_missing_data_and_overflow_are_rejected() {
    let fine = context("0.05", Some("0.001"));
    assert_eq!(
        CompactProfile::encode_price(decimal("100.26"), &fine),
        Err(Error::NotOnTick)
    );
    assert_eq!(
        CompactProfile::encode_quantity(decimal("0.0005"), &fine),
        Err(Error::NotOnLot)
    );
    assert_eq!(
        CompactProfile::supports(&context("0.05", None)),
        Err(Error::MissingLotSize)
    );
    let tiny = context("0.0000000000000000000000000001", Some("1"));
    assert_eq!(
        CompactProfile::encode_price(decimal("1000000"), &tiny),
        Err(Error::Overflow)
    );
}

#[test]
fn counts_from_other_instruments_or_revisions_are_not_comparable() {
    let numeric = context("0.01", Some("1"));
    let mut table = ContextTable::default();
    let mut register = |instrument_id, revision, stream_id: &str| {
        let mut numeric = numeric.clone();
        numeric.revision = revision;
        table
            .register(StreamContext {
                exchange: Exchange::Bybit,
                instrument_id,
                symbol: "S".into(),
                stream_id: stream_id.into(),
                base_currency: "A".into(),
                quote_currency: "B".into(),
                numeric,
            })
            .unwrap()
    };
    let streams = [
        register(1, 1, "a"),
        register(1, 1, "b"),
        register(1, 2, "c"),
        register(2, 1, "d"),
    ];
    let price = |stream| {
        CompactProfile::encode_price(decimal("1"), &numeric)
            .unwrap()
            .at(table.scale(stream).unwrap())
    };
    let [a, b, revised, other] = streams.map(price);
    assert_eq!(a, b);
    for different in [revised, other] {
        assert_ne!(a, different);
        assert_eq!(a.partial_cmp(&different), None);
    }
}

#[test]
fn fixed_point_parser_agrees_with_the_decimal_parser() {
    for text in [
        "0",
        "-0",
        "1",
        "-12.50",
        "84500.12345678",
        "0.000000010",
        "+7.5",
    ] {
        let scaled = parse_fixed(text.as_bytes(), 8, "test").unwrap();
        assert_eq!(Decimal::new(scaled, 8), decimal(text), "{text}");
    }
    for text in [
        "",
        "-",
        ".",
        "1.2.3",
        "1e3",
        "0.000000001",
        "92233720368.54775808",
        "abc",
    ] {
        assert!(parse_fixed(text.as_bytes(), 8, "test").is_err(), "{text}");
    }
    assert_eq!(
        parse_fixed(b"-9223372036854775808", 0, "test").unwrap(),
        i64::MIN
    );
}

/// Recorded sizes, so a layout change is noticed and the documentation updated.
#[test]
fn record_sizes() {
    use spectra_canonical_v1::Level;
    use spectra_canonical_v1::Lots;
    use spectra_canonical_v1::Ticks;
    use spectra_canonical_v1::Trade;
    use spectra_canonical_v1::TradeRecord;
    assert_eq!(
        (
            size_of::<Trade>(),
            size_of::<TradeRecord<Decimal, Decimal>>(),
            size_of::<TradeRecord<Ticks, Lots>>(),
            size_of::<Level<Decimal, Decimal>>(),
            size_of::<Level<Ticks, Lots>>(),
        ),
        (320, 64, 48, 40, 32)
    );
}
