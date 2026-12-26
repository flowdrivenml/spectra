//! Generated properties. Failures shrink and are saved beside this file in
//! `properties.proptest-regressions`; commit that file.
use proptest::prelude::*;
use rust_decimal::Decimal;
use spectra_bench_support::spectra_compare;
use spectra_bench_support::verify::exact_sequence;
use spectra_book::BookLevel;
use spectra_book::BookStore;
use spectra_canonical_v1::BookSide;
use spectra_canonical_v1::CanonicalProfile;
use spectra_canonical_v1::CompactProfile;
use spectra_canonical_v1::NumericContext;
use spectra_instruments::InstrumentKind;
use spectra_instruments::InstrumentSpec;
use spectra_instruments::QuantityEncoding;
use spectra_merge::BinaryHeapSelector;
use spectra_merge::HeadSelector;
use spectra_merge::IterSource;
use spectra_merge::LinearScanSelector;
use spectra_merge::MergePoll;
use spectra_merge::Merger;
use spectra_merge::SourceOrder;

fn context(tick: i64) -> NumericContext {
    NumericContext {
        spec: InstrumentSpec {
            instrument_kind: InstrumentKind::Spot,
            contract_kind: None,
            tick_size: Decimal::new(tick, 8),
            contract_value: None,
            contract_value_asset: None,
        },
        revision: 1,
        unit: QuantityEncoding::Base,
        lot_size: Some(Decimal::ONE),
        effective: None,
    }
}

/// Streams of nondecreasing times with many ties; empty streams included.
fn streams() -> impl Strategy<Value = Vec<Vec<(i64, u32)>>> {
    prop::collection::vec(prop::collection::vec(0_i64..3, 0..20), 1..12).prop_map(|streams| {
        streams
            .into_iter()
            .enumerate()
            .map(|(source, gaps)| {
                gaps.into_iter()
                    .scan(0, |time, gap| {
                        *time += gap;
                        Some((*time, source as u32))
                    })
                    .collect()
            })
            .collect()
    })
}

fn merged<H: HeadSelector>(streams: &[Vec<(i64, u32)>]) -> Vec<(i64, u32)> {
    let sources = streams
        .iter()
        .map(|s| IterSource::new(s.clone(), |e: &(i64, u32)| e.0))
        .collect();
    let mut merger = Merger::<_, H>::new(sources, SourceOrder::Timestamp).unwrap();
    let mut output = Vec::new();
    while let MergePoll::Ready(head) = merger.poll().unwrap() {
        output.push(head.event);
    }
    output
}

proptest! {
    #[test]
    fn ticks_round_trip_exactly(tick in 1_i64..1_000_000, count in -1_000_000_000_i64..1_000_000_000) {
        let context = context(tick);
        let value = Decimal::from(count) * context.spec.tick_size;
        let ticks = CompactProfile::encode_price(value, &context).unwrap();
        prop_assert_eq!(ticks.0, count);
        prop_assert_eq!(CompactProfile::decode_price(ticks, &context).unwrap(), value);
    }

    #[test]
    fn values_between_ticks_are_rejected(tick in 2_i64..1_000_000, count in 0_i64..1_000_000, part in 1_i64..1_000_000) {
        let context = context(tick);
        let value = Decimal::from(count) * context.spec.tick_size + Decimal::new(1 + part % (tick - 1), 8);
        prop_assert!(CompactProfile::encode_price(value, &context).is_err());
    }

    #[test]
    fn strategies_agree_and_keep_every_event(input in streams()) {
        let heap = merged::<BinaryHeapSelector>(&input);
        prop_assert_eq!(heap.len(), input.iter().map(Vec::len).sum::<usize>());
        spectra_compare! {
            reference: |input: &Vec<Vec<(i64, u32)>>| merged::<BinaryHeapSelector>(input),
            candidate: |input: &Vec<Vec<(i64, u32)>>| merged::<LinearScanSelector>(input),
            inputs: [input],
            equivalence: |a: &Vec<(i64, u32)>, b: &Vec<(i64, u32)>| exact_sequence(a, b),
        }
    }

    /// A batch with one bad level changes nothing.
    #[test]
    fn a_rejected_batch_leaves_the_book_unchanged(
        prices in prop::collection::btree_set(1_i64..1000, 1..20),
        bad in any::<prop::sample::Index>(),
    ) {
        let level = |quantity: i64| BookLevel {
            quantity_base: Some(Decimal::from(quantity)),
            quantity_quote: None,
            quantity_contracts: None,
            order_count: None,
        };
        let mut book = BookStore::new();
        book.apply_snapshot(vec![(Decimal::ONE, level(1))], vec![]).unwrap();
        let before = book.bids().clone();
        let mut updates: Vec<_> = prices
            .iter()
            .map(|&p| (BookSide::Bid, Decimal::from(p + 1), level(2)))
            .collect();
        let index = bad.index(updates.len());
        updates[index].2 = level(-1);
        prop_assert!(book.apply_batch(updates).is_err());
        prop_assert_eq!(book.bids(), &before);
    }
}
