//! Using Spectra's components on their own and together.
//!
//! `cargo run --example composition`

mod fixture;

use rust_decimal::Decimal;
use spectra_canonical_v1::AggressorSide;
use spectra_canonical_v1::CompactProfile;
use spectra_canonical_v1::DecimalProfile;
use spectra_canonical_v1::QuantityView;
use spectra_canonical_v1::TradeSide;
use spectra_convert::ConversionDecimal;
use spectra_convert::ConversionGraph;
use spectra_convert::ReferenceInstrument;
use spectra_convert::apply_conversion;
use spectra_convert::evaluate_conversion_path;
use spectra_convert::reference::ReferenceKey;
use spectra_convert::reference::ReferenceObservation;
use spectra_convert::reference::ReferenceState;
use spectra_instruments::Currency;
use spectra_instruments::InstrumentIdentity;
use spectra_instruments::InstrumentKind;
use spectra_merge::BinaryHeapSelector;
use spectra_merge::HeadSelector;
use spectra_merge::IterSource;
use spectra_merge::LinearScanSelector;
use spectra_merge::MergePoll;
use spectra_merge::Merger;
use spectra_merge::SourceOrder;
use spectra_pipeline::ConversionRequest;
use spectra_pipeline::Observation;
use spectra_pipeline::SourceEvent;
use spectra_pipeline::compute::signed_volume;
use spectra_pipeline::run;
use spectra_registry::ComponentConfig;
use spectra_registry::Registry;

fn decimal(value: &str) -> Decimal {
    value.parse().unwrap()
}

/// A: decode records straight into a consumer; nothing is written.
fn normalization_only() -> usize {
    let events = fixture::trades(
        "timestamp,price,size,side\n1,10,2,buy\n2,11,1,sell\n",
        "0.01",
    );
    let mut notional = Decimal::ZERO;
    for event in &events {
        if let SourceEvent::Trade(trade) = event {
            notional += trade.quantity.quote.unwrap();
        }
    }
    assert_eq!(notional, decimal("31"));
    events.len()
}

fn merge<H: HeadSelector>(streams: &[Vec<(i64, char)>]) -> String {
    let sources = streams
        .iter()
        .map(|events| IterSource::new(events.clone(), |event: &(i64, char)| event.0))
        .collect();
    let mut merger = Merger::<_, H>::new(sources, SourceOrder::FullKey).unwrap();
    let mut merged = String::new();
    while let MergePoll::Ready(head) = merger.poll().unwrap() {
        merged.push(head.event.1);
    }
    merged
}

/// B and F: merge application streams, with either strategy.
fn merge_only() -> String {
    let streams = [vec![(1, 'a'), (3, 'c')], vec![(1, 'b'), (2, 'x')], vec![]];
    let heap = merge::<BinaryHeapSelector>(&streams);
    assert_eq!(heap, merge::<LinearScanSelector>(&streams));
    // Equal timestamps resolve by stream rank.
    assert_eq!(heap, "abxc");
    heap
}

/// C: plan a path, hold a reference and convert supplied values.
fn conversion_only() -> ConversionDecimal {
    let btc = Currency::new("BTC").unwrap();
    let usdt = Currency::new("USDT").unwrap();
    let reference = ReferenceInstrument {
        dataset_id: 0,
        stream_rank: 0,
        stream_id: "btcusdt".into(),
        identity: InstrumentIdentity {
            exchange: "bybit".into(),
            symbol: "BTCUSDT".into(),
            instrument_kind: InstrumentKind::Spot,
            contract_kind: None,
        },
        base_currency: btc.clone(),
        quote_currency: usdt.clone(),
    };
    let paths = ConversionGraph::new(&[reference])
        .unwrap()
        .find_paths(&btc, &usdt, 1)
        .unwrap();
    let value = |text| ConversionDecimal::from_decimal(decimal(text)).unwrap();
    let mut state = ReferenceState::new();
    state
        .update(ReferenceObservation {
            dataset_id: 0,
            stream_id: "btcusdt".into(),
            key: ReferenceKey::new(100, 0, 0, 0),
            price: value("100000"),
        })
        .unwrap();
    let at = ReferenceKey::new(110, 1, 0, 0);
    let conversion = evaluate_conversion_path(&paths[0], &state, at, 1_000).unwrap();
    let (price, _) = apply_conversion(value("0.04"), None, &conversion).unwrap();
    assert_eq!(price, value("4000"));
    price
}

fn pipeline<P: spectra_canonical_v1::CanonicalProfile, H: HeadSelector>() -> Vec<Observation> {
    let request = ConversionRequest {
        target_quote: "USDT".into(),
        max_hops: 1,
        max_staleness_ns: 1_000_000_000,
    };
    let mut observed = Vec::new();
    run::<P, H>(&fixture::input(), Some(&request), |observation| {
        observed.push(observation)
    })
    .unwrap();
    observed
}

/// D, E and F: the whole in-memory pipeline, in both representations and with
/// both strategies, yields the same logical observations.
fn complete_pipeline() -> Vec<Observation> {
    let reference = pipeline::<DecimalProfile, BinaryHeapSelector>();
    assert_eq!(reference, pipeline::<CompactProfile, BinaryHeapSelector>());
    assert_eq!(reference, pipeline::<DecimalProfile, LinearScanSelector>());
    assert_eq!(reference, pipeline::<CompactProfile, LinearScanSelector>());
    reference
}

/// The same composition chosen from configuration instead of by type.
fn selected_at_run_time() -> Vec<Observation> {
    let input = fixture::input();
    let config = "[merge]\nimplementation = 'linear_scan'\n\
                  [conversion]\ntarget_quote = 'USDT'\nmax_hops = 1\n\
                  max_staleness_ns = 1_000_000_000";
    let registry = Registry::builtin().unwrap();
    let plan = ComponentConfig::parse(config)
        .unwrap()
        .plan(&registry)
        .unwrap();
    let pipeline = plan.prepare().unwrap();
    pipeline.check_contexts(&input.contexts).unwrap();
    let mut observed = Vec::new();
    pipeline
        .run(&input, &mut |observation| observed.push(observation))
        .unwrap();
    observed
}

/// G: a record the crate has never seen, used by a crate computation.
struct Fill {
    lots: i64,
    taker_bought: bool,
}

impl QuantityView for Fill {
    type Quantity = i64;
    fn quantity(&self) -> Option<i64> {
        Some(self.lots)
    }
}

impl AggressorSide for Fill {
    fn aggressor_side(&self) -> TradeSide {
        if self.taker_bought {
            TradeSide::Buy
        } else {
            TradeSide::Sell
        }
    }
}

fn application_record() -> (i64, i64) {
    let fills = [
        Fill {
            lots: 5,
            taker_bought: true,
        },
        Fill {
            lots: 2,
            taker_bought: false,
        },
    ];
    let volume = signed_volume(&fills, i64::checked_add).unwrap();
    (volume.buy, volume.sell)
}

fn main() {
    println!("A normalization only : {} trades", normalization_only());
    println!("B merge only         : {}", merge_only());
    println!(
        "C conversion only    : {:?}",
        conversion_only().mantissa().to_string()
    );
    println!(
        "D-F full pipeline    : {} observations",
        complete_pipeline().len()
    );
    println!(
        "configured at run time: {} observations",
        selected_at_run_time().len()
    );
    println!("G application record : {:?}", application_record());
}

#[cfg(test)]
mod tests {
    use super::*;
    use spectra_pipeline::Payload;
    use spectra_pipeline::Valuation;

    #[test]
    fn examples_hold() {
        assert_eq!(normalization_only(), 2);
        merge_only();
        conversion_only();
        assert_eq!(application_record(), (5, 2));
    }

    #[test]
    fn pipeline_is_causal_and_keeps_whole_messages() {
        let observed = complete_pipeline();
        assert_eq!(observed, selected_at_run_time());
        assert_eq!(observed.len(), 7);
        // The first ETHBTC trade precedes every reference and stays unpriced.
        assert!(matches!(
            &observed[0].payload,
            Payload::Trade {
                valuation: Valuation::Unavailable,
                ..
            }
        ));
        let sizes: Vec<usize> = observed
            .iter()
            .filter_map(|o| match &o.payload {
                Payload::Depth { levels, .. } => Some(levels.len()),
                _ => None,
            })
            .collect();
        assert_eq!(sizes, [2, 2, 0]);
    }
}
