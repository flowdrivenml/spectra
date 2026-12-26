//! Venues, instruments, revisions and streams.

use spectra_canonical::context::*;
use spectra_canonical::*;

fn exact(text: &str) -> Exact {
    Exact::parse(text).unwrap()
}

fn specification(
    revision: u32,
    from: Option<i64>,
    until: Option<i64>,
    tick: &str,
) -> Specification {
    Specification {
        revision: Revision(revision),
        effective_from: from.map(Timestamp),
        effective_until: until.map(Timestamp),
        increments: Increments::new(exact(tick), Some(exact("0.001"))).unwrap(),
        denomination: Denomination::Base,
        contract: None,
        option: None,
        expiry: None,
    }
}

fn catalog(category: InstrumentCategory) -> (Catalog, InstrumentKey) {
    let mut catalog = Catalog::default();
    let venue = catalog.add_venue("bybit").unwrap();
    let btc = catalog.add_currency("BTC").unwrap();
    let usdt = catalog.add_currency("USDT").unwrap();
    let key = catalog
        .add_instrument(Instrument {
            venue,
            symbol: "BTCUSDT".into(),
            category,
            base: btc,
            quote: usdt,
            settlement: usdt,
        })
        .unwrap();
    (catalog, key)
}

#[test]
fn a_new_tick_size_is_a_new_revision_and_a_new_scale() {
    let (mut catalog, key) = catalog(InstrumentCategory::Perpetual);
    catalog
        .add_specification(key, specification(1, None, Some(100), "0.1"))
        .unwrap();
    catalog
        .add_specification(key, specification(2, Some(100), None, "0.01"))
        .unwrap();
    let revision = |t| {
        catalog
            .specification_at(key, Timestamp(t))
            .unwrap()
            .revision
    };
    assert_eq!((revision(99), revision(100)), (Revision(1), Revision(2)));

    let mut add = |name: &str, revision| {
        catalog
            .add_stream(Stream {
                instrument: key,
                revision: Revision(revision),
                name: name.into(),
            })
            .unwrap()
    };
    let (old, new) = (add("old", 1), add("new", 2));
    let old: Scales<CompactProfile> = catalog.scales(old).unwrap();
    let new: Scales<CompactProfile> = catalog.scales(new).unwrap();
    assert_ne!(old.price, new.price);
    assert_eq!(old.quantity, new.quantity);
}

#[test]
fn inconsistent_context_is_refused() {
    let (mut catalog, key) = catalog(InstrumentCategory::Spot);
    catalog
        .add_specification(key, specification(1, None, None, "0.1"))
        .unwrap();
    // The first period never ends, and revisions only increase.
    for bad in [
        specification(2, Some(5), None, "0.1"),
        specification(1, Some(5), None, "0.1"),
    ] {
        assert!(matches!(
            catalog.add_specification(key, bad),
            Err(ContextError::Specification(_))
        ));
    }
    assert_eq!(
        catalog.add_venue("bybit"),
        Err(ContextError::Duplicate("venue"))
    );
    let stream = Stream {
        instrument: key,
        revision: Revision(9),
        name: "s".into(),
    };
    assert_eq!(
        catalog.add_stream(stream),
        Err(ContextError::Unknown("specification"))
    );
    assert!(catalog.scales::<CompactProfile>(StreamKey(0)).is_err());
}

#[test]
fn options_need_their_terms_and_only_options_have_them() {
    let terms = OptionSpec {
        strike: exact("70000"),
        right: OptionRight::Call,
        exercise: ExerciseStyle::European,
    };
    let mut option = specification(1, None, None, "0.5");
    option.option = Some(terms);
    let (mut spot, key) = catalog(InstrumentCategory::Spot);
    assert!(spot.add_specification(key, option.clone()).is_err());
    let (mut options, key) = catalog(InstrumentCategory::Option);
    assert!(
        options
            .add_specification(key, specification(1, None, None, "0.5"))
            .is_err()
    );
    assert!(
        options.add_specification(key, option.clone()).is_err(),
        "no expiry"
    );
    option.expiry = Some(Timestamp(1_000));
    options.add_specification(key, option).unwrap();
}
