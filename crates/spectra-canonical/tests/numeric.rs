//! Exactness, limits, round trips and scale compatibility.

#![cfg(feature = "decimal")]

use std::cmp::Ordering;

use rust_decimal::Decimal;
use spectra_canonical::numeric::{Increment, MAX_SCALE};
use spectra_canonical::*;

fn exact(text: &str) -> Exact {
    Exact::parse(text).unwrap()
}
fn step(text: &str) -> Increment {
    Increment::new(exact(text)).unwrap()
}

#[test]
fn exact_text_round_trips_and_normalizes() {
    for (text, shown) in [
        ("0", "0"),
        ("-0.50", "-0.5"),
        ("12.3400", "12.34"),
        ("007", "7"),
        (
            "-170141183460469231731687303715884105728",
            "-170141183460469231731687303715884105728",
        ),
        (
            "0.00000000000000000000000000000000000001",
            "0.00000000000000000000000000000000000001",
        ),
    ] {
        assert_eq!(exact(text).to_string(), shown);
    }
    assert_eq!(exact("1.0"), Exact::from(1));
    for bad in ["", "-", ".5", "1.", "1e3", "1_000", " 1", "NaN", "+1"] {
        assert_eq!(Exact::parse(bad), Err(NumericError::Syntax), "{bad:?}");
    }
    assert_eq!(
        Exact::parse("170141183460469231731687303715884105728"),
        Err(NumericError::Overflow)
    );
    assert_eq!(Exact::new(1, MAX_SCALE + 1), Err(NumericError::Overflow));
}

#[test]
fn integers_count_increments_without_rounding() {
    let tick = step("0.25");
    let price = Price::<i64>::encode(exact("84500.75"), &tick).unwrap();
    assert_eq!(price.0, 338_003);
    assert_eq!(price.decode(&tick), Ok(exact("84500.75")));
    assert_eq!(
        Price::<i64>::encode(exact("84500.8"), &tick),
        Err(NumericError::OffIncrement)
    );
    // Increments need not be powers of ten, nor below one.
    assert_eq!(i64::encode(exact("150"), &step("50")), Ok(3));
    assert_eq!(
        <i64 as Repr>::scale(None),
        Err(NumericError::MissingIncrement)
    );
    assert_eq!(
        Increment::new(Exact::ZERO),
        Err(NumericError::InvalidIncrement)
    );
    assert_eq!(
        Increment::new(exact("-1")),
        Err(NumericError::InvalidIncrement)
    );
}

#[test]
fn every_width_reports_its_own_limits() {
    let one = step("1");
    let at = |value: i128| Exact::new(value, 0).unwrap();
    assert_eq!(i32::encode(at(i32::MAX.into()), &one), Ok(i32::MAX));
    assert_eq!(
        i32::encode(at(i128::from(i32::MAX) + 1), &one),
        Err(NumericError::Overflow)
    );
    assert_eq!(i64::encode(at(i64::MIN.into()), &one), Ok(i64::MIN));
    assert_eq!(u32::encode(at(-1), &one), Err(NumericError::Overflow));
    assert_eq!(u64::encode(at(u64::MAX.into()), &one), Ok(u64::MAX));
    assert_eq!(i128::MAX.decode(&step("2")), Err(NumericError::Overflow));
}

#[test]
fn decimal_round_trips_or_fails() {
    for text in [
        "0",
        "-3.5",
        "0.0000000000000000000000000001",
        "79228162514264337593543950335",
    ] {
        let value = Decimal::encode(exact(text), &()).unwrap();
        assert_eq!(value.decode(&()), Ok(exact(text)), "{text}");
    }
    for text in [
        "0.00000000000000000000000000001",
        "79228162514264337593543950336",
    ] {
        assert_eq!(
            Decimal::encode(exact(text), &()),
            Err(NumericError::Overflow)
        );
    }
}

#[test]
fn floats_are_approximate_and_say_so() {
    const { assert!(!<f64 as Repr>::EXACT && <i64 as Repr>::EXACT) };
    let value = f64::encode(exact("0.1"), &()).unwrap();
    assert_eq!(value.decode(&()), Ok(exact("0.1")));
    // More digits than a double holds are lost, which integers would refuse.
    let long = exact("0.1000000000000000000000001");
    assert_eq!(f64::encode(long, &()), Ok(0.1));
    assert_eq!(f64::NAN.decode(&()), Err(NumericError::NotFinite));
    assert_eq!(f64::INFINITY.sign(), None);
    assert_eq!((-0.0_f32).sign(), Some(Ordering::Equal));
}

#[test]
fn float_fast_path_agrees_with_parsing() {
    for mantissa in [
        1_i64,
        -7,
        123_456_789,
        (1 << 53) - 1,
        (1 << 53) + 1,
        i64::MAX,
    ] {
        for scale in [0, 1, 8, 15, 22, 23, 30] {
            let value = Exact::new(mantissa.into(), scale).unwrap();
            let parsed: f64 = value.to_string().parse().unwrap();
            assert_eq!(f64::encode(value, &()), Ok(parsed), "{value}");
            let parsed: f32 = value.to_string().parse().unwrap();
            assert_eq!(f32::encode(value, &()), Ok(parsed), "{value}");
        }
    }
}

#[test]
fn accumulation_is_wider_than_storage_and_checked() {
    let sum = i32::accumulate(i64::from(i32::MAX), i32::MAX);
    assert_eq!(sum, Some(2 * i64::from(i32::MAX)));
    assert_eq!(i64::accumulate(i128::MAX, 1), None);
    // A decimal sum that would have to round is refused.
    assert_eq!(Decimal::accumulate(Decimal::MAX, Decimal::new(1, 1)), None);
    assert_eq!(f64::accumulate(f64::MAX, f64::MAX), None);
}

#[test]
fn profiles_convert_without_decimal_and_keep_scales_apart() {
    let increments = Increments::new(exact("0.1"), Some(exact("0.001"))).unwrap();
    let compact = Scales::<CompactProfile>::new(&increments).unwrap();
    let light = Scales::<LightProfile>::new(&increments).unwrap();
    let price = Price::<i64>::encode(exact("65000.1"), &compact.price).unwrap();
    let narrow: Price<i32> = price.recode(&compact.price, &light.price).unwrap();
    assert_eq!(narrow.0, 650_001);
    // The notional unit is tick times lot.
    assert_eq!(compact.notional.get(), exact("0.0001"));

    let other = Increments::new(exact("0.01"), Some(exact("0.001"))).unwrap();
    assert_ne!(compact, Scales::new(&other).unwrap());

    // Without a lot size only profiles that need no increment work.
    let no_lot = Increments::new(exact("0.1"), None).unwrap();
    assert_eq!(
        Scales::<CompactProfile>::new(&no_lot),
        Err(NumericError::MissingIncrement)
    );
    assert!(Scales::<DecimalProfile>::new(&no_lot).is_ok());
    assert!(Scales::<ResearchProfile>::new(&no_lot).is_ok());
}

#[test]
fn optional_values_cost_no_tag() {
    assert_eq!(size_of::<OptTimestamp>(), 8);
    assert_eq!(OptTimestamp::default().get(), None);
    assert_eq!(OptTimestamp::some(Timestamp(0)).get(), Some(Timestamp(0)));
    assert_eq!(OptTimestamp::some(Timestamp(i64::MIN)), OptTimestamp::NONE);
    assert_eq!(OptSequence::some(numeric::Sequence(u64::MAX)).get(), None);
    assert_eq!(Timestamp(i64::MAX).checked_add(DurationNs(1)), None);
}
