//! Every family: what it preserves and what validation rejects.

#![cfg(feature = "decimal")]

use std::num::NonZeroU32;

use spectra_canonical::context::{Revision, StreamKey};
use spectra_canonical::events::*;
use spectra_canonical::numeric::Sequence;
use spectra_canonical::validate::{DepthValidator, Validate, Violation};
use spectra_canonical::*;

type P = CompactProfile;

fn at(time: i64) -> Time {
    Time {
        event_time: Timestamp(time),
    }
}

fn trade() -> Trade<P, Time> {
    Trade {
        header: at(5),
        price: Price(100),
        quantity: Quantity(3),
        side: Side::Sell,
        flags: TradeFlags::UNKNOWN.with_rpi(false).with_block(true),
        ext: (),
    }
}

#[test]
fn trades_keep_flags_identifiers_and_aggregation_apart() {
    let t = trade();
    assert_eq!((t.flags.block(), t.flags.rpi()), (Some(true), Some(false)));
    assert_eq!(TradeFlags::UNKNOWN.block(), None);
    let identified: Trade<P, Time, TradeId<u128>> = Trade {
        header: t.header,
        price: t.price,
        quantity: t.quantity,
        side: t.side,
        flags: t.flags,
        ext: TradeId(u128::MAX),
    };
    assert_eq!(identified.trade_id(), u128::MAX);
    let aggregate: AggregatedTrade<P, Time, TradeIdRange> = AggregatedTrade {
        header: at(5),
        price: Price(100),
        quantity: Quantity(7),
        side: Side::Buy,
        flags: TradeFlags::UNKNOWN,
        executions: NonZeroU32::new(3),
        ext: TradeIdRange {
            first: 10,
            last: 12,
        },
    };
    assert_eq!(aggregate.validate(), Ok(()));
    assert_eq!(aggregate.ext.last - aggregate.ext.first, 2);
    let mut bad = t;
    bad.quantity = Quantity(0);
    assert_eq!(bad.validate(), Err(Violation::NotPositive("quantity")));
    bad.price = Price(-1);
    assert_eq!(bad.validate(), Err(Violation::NotPositive("price")));
}

#[test]
fn recorded_headers_keep_every_time_and_keys_identify_streams() {
    let header = Keyed {
        stream: StreamKey(7),
        header: Recorded {
            event_time: Timestamp(10),
            publication_time: OptTimestamp::some(Timestamp(12)),
            receive_time: OptTimestamp::NONE,
            sequence: OptSequence::some(Sequence(42)),
            ordinal: 3,
            flags: EventFlags::SYNTHETIC.with(EventFlags::AFTER_GAP),
        },
    };
    let quote: BestBidOffer<P, _> = BestBidOffer {
        header,
        bid: Some(BookLevel {
            price: Price(101),
            quantity: None,
        }),
        ask: None,
        ext: (),
    };
    assert_eq!(quote.event_time(), Timestamp(10));
    assert_eq!(quote.publication_time(), Some(Timestamp(12)));
    assert_eq!(quote.receive_time(), None);
    assert_eq!(quote.sequence(), Some(Sequence(42)));
    assert_eq!(quote.ordinal(), 3);
    assert_eq!(quote.stream_key(), StreamKey(7));
    assert!(quote.flags().contains(EventFlags::AFTER_GAP));
    assert!(!quote.flags().contains(EventFlags::REPLAYED));
    assert_eq!(quote.validate(), Ok(()));
    assert!(!quote.is_crossed());

    let top: TopOfBook<P, Time> = TopOfBook {
        header: at(1),
        side: BookSide::Ask,
        best: None,
        ext: (),
    };
    assert_eq!((top.validate(), top.book_side()), (Ok(()), BookSide::Ask));
}

fn message(kind: DepthKind, levels: &[Level<P>]) -> DepthMessage<P, Time, &[Level<P>]> {
    DepthMessage::new(at(1), kind, SequenceRange::default(), levels)
}

#[test]
fn depth_distinguishes_delete_from_missing_and_checks_whole_messages() {
    let bid = |price, change| Level::<P>::new(BookSide::Bid, Price(price), change);
    let set = LevelChange::Set(Quantity(1));
    let add = LevelChange::Add(Quantity(-1));
    let bounded = DepthKind::Bounded {
        per_side: NonZeroU32::MIN,
    };
    let mut validator = DepthValidator::default();
    let mut check = |kind, levels: &[Level<P>]| validator.validate(&message(kind, levels));

    for (kind, change, allowed) in [
        (DepthKind::Snapshot, set, true),
        (DepthKind::Snapshot, LevelChange::Delete, false),
        (DepthKind::Snapshot, LevelChange::Unknown, true),
        (DepthKind::Snapshot, add, false),
        (DepthKind::Absolute, LevelChange::Delete, true),
        (DepthKind::Absolute, add, false),
        (DepthKind::Relative, add, true),
        (DepthKind::Relative, set, false),
        (DepthKind::Relative, LevelChange::Unknown, false),
        (bounded, LevelChange::Delete, false),
    ] {
        let result = check(kind, &[bid(1, change)]);
        assert_eq!(result.is_ok(), allowed, "{kind:?} {change:?}");
    }
    assert_eq!(
        check(
            DepthKind::Absolute,
            &[bid(1, LevelChange::Set(Quantity(0)))]
        ),
        Err(Violation::NotPositive("quantity"))
    );
    // One bad level rejects the message; a price may appear once per side.
    let twice = [bid(2, set), bid(1, set), bid(2, LevelChange::Delete)];
    assert_eq!(
        check(DepthKind::Absolute, &twice),
        Err(Violation::DuplicatePrice { index: 2 })
    );
    let ask = Level::new(BookSide::Ask, Price(2), set);
    assert_eq!(check(DepthKind::Absolute, &[bid(2, set), ask]), Ok(()));
    assert_eq!(check(bounded, &[bid(2, set), ask]), Ok(()));
    assert_eq!(
        check(bounded, &[bid(2, set), bid(1, set)]),
        Err(Violation::OverBound)
    );
    assert_eq!(check(DepthKind::Reset, &[]), Ok(()));
    assert_eq!(
        check(DepthKind::Reset, &[ask]),
        Err(Violation::ResetWithLevels)
    );
    assert_eq!(
        check(DepthKind::Absolute, &[]),
        Ok(()),
        "an empty message is a message"
    );

    let mut backwards = message(DepthKind::Absolute, &[]);
    backwards.sequence.first = OptSequence::some(Sequence(2));
    backwards.sequence.last = OptSequence::some(Sequence(1));
    assert_eq!(
        validator.validate(&backwards),
        Err(Violation::SequenceOrder)
    );
}

#[test]
fn levels_live_in_any_storage_and_may_count_orders() {
    let level = Level {
        price: Price(5),
        change: LevelChange::Set(Quantity(2)),
        side: BookSide::Bid,
        extra: OrderCount(NonZeroU32::new(4)),
    };
    let range = SequenceRange::default();
    let owned: DepthMessage<P, Time, Vec<_>, OrderCount> =
        DepthMessage::new(at(1), DepthKind::Snapshot, range, vec![level]);
    let array: DepthMessage<P, Time, [_; 1], OrderCount> =
        DepthMessage::new(at(1), DepthKind::Snapshot, range, [level]);
    let mut inline = arrayvec::ArrayVec::<_, 8>::new();
    inline.push(level);
    let fixed: DepthMessage<P, Time, _, OrderCount> =
        DepthMessage::new(at(1), DepthKind::Snapshot, range, inline);
    assert_eq!(owned.levels(), array.levels());
    assert_eq!(owned.levels(), fixed.levels());
    assert_eq!(owned.levels()[0].extra.0, NonZeroU32::new(4));

    let single: LevelUpdate<P, Time> = LevelUpdate {
        header: at(1),
        level: Level::new(BookSide::Ask, Price(1), LevelChange::Delete),
    };
    assert_eq!(single.validate(), Ok(()));
}

#[test]
fn batches_keep_message_boundaries_and_trade_columns_round_trip() {
    let level = |price| Level::<P>::new(BookSide::Bid, Price(price), LevelChange::Delete);
    let mut batch = batch::DepthBatch::<P, Time>::with_capacity(4, 4);
    batch.push(&message(DepthKind::Absolute, &[level(1), level(2)]));
    batch.push(&message(DepthKind::Reset, &[]));
    batch.push(&message(DepthKind::Absolute, &[level(3)]));
    let lengths: Vec<usize> = batch.iter().map(|m| m.levels().len()).collect();
    assert_eq!(lengths, [2, 0, 1]);
    assert_eq!(batch.get(1).unwrap().kind, DepthKind::Reset);
    assert_eq!(batch.get(3), None);

    let mut columns = batch::TradeColumns::<P, Time>::with_capacity(1);
    columns.push(trade());
    assert_eq!(columns.get(0), Some(trade()));
    assert_eq!(columns.get(1), None);
    assert_eq!(columns.quantities(), [Quantity(3)]);
}

#[test]
fn orders_derivatives_options_and_status() {
    let order = |action| OrderEvent::<P, Time, u128> {
        header: at(1),
        order_id: 9,
        action,
        ext: (),
    };
    for action in [
        OrderAction::Add {
            side: BookSide::Bid,
            price: Price(1),
            quantity: Quantity(1),
        },
        OrderAction::Modify {
            price: None,
            quantity: Some(Quantity(2)),
        },
        OrderAction::Cancel { quantity: None },
        OrderAction::Execute {
            quantity: Quantity(1),
            price: None,
            match_id: Some(4),
        },
        OrderAction::Clear,
    ] {
        assert_eq!(order(action).validate(), Ok(()), "{action:?}");
    }
    assert!(
        order(OrderAction::Cancel {
            quantity: Some(Quantity(0))
        })
        .validate()
        .is_err()
    );

    // Funding may be negative; observation and effect are different times.
    let funding: FundingEstimate<P, Time> = FundingEstimate {
        header: at(10),
        rate: Rate(-10_000),
        applies_at: Timestamp(100),
        interval: OptDuration::some(DurationNs(8)),
        ext: (),
    };
    assert_eq!(funding.validate(), Ok(()));
    assert_eq!(
        (funding.event_time(), funding.effective_time()),
        (Timestamp(10), Timestamp(100))
    );
    let settled: FundingSettlement<P, Time> = FundingSettlement {
        header: at(101),
        rate: funding.rate,
        settled: Timestamp(100),
        mark_price: Some(Price(0)),
        ext: (),
    };
    assert!(settled.validate().is_err());
    let liquidation: Liquidation<P, Time> = Liquidation {
        header: at(1),
        side: Side::Sell,
        price: Price(9),
        quantity: Quantity(1),
        basis: LiquidationPrice::Bankruptcy,
        ext: (),
    };
    let interest: OpenInterest<P, Time> = OpenInterest {
        header: at(1),
        quantity: Quantity(0),
        value: None,
        ext: (),
    };
    assert_eq!(
        (liquidation.validate(), interest.validate()),
        (Ok(()), Ok(()))
    );
    let settlement: SettlementPrice<P, Time> = SettlementPrice {
        header: at(1),
        price: Price(9),
        effective: Timestamp(2),
        kind: SettlementKind::Final,
        ext: (),
    };
    let mark: MarkPrice<P, Time> = MarkPrice {
        header: at(1),
        price: Price(9),
        ext: (),
    };
    let index: IndexPrice<P, Time> = IndexPrice {
        header: at(1),
        price: Price(9),
        ext: (),
    };
    assert_eq!(settlement.price(), mark.price());
    assert_eq!(index.validate(), Ok(()));

    let iv: IvObservation<P, Time> = IvObservation {
        header: at(1),
        kind: IvKind::Mark,
        value: Volatility(-1),
        ext: (),
    };
    assert_eq!(iv.validate(), Err(Violation::Negative("volatility")));
    let greeks: Greeks<ResearchProfile, Time> = Greeks {
        header: at(1),
        values: GreekValues {
            delta: Some(Greek(-0.5)),
            gamma: None,
            vega: Some(Greek(f64::NAN)),
            theta: None,
            rho: None,
        },
        underlying_price: None,
        ext: (),
    };
    assert_eq!(greeks.validate(), Err(Violation::NotFinite("greek")));
    let summary: OptionSummary<DecimalProfile, Time> = OptionSummary {
        header: at(1),
        mark_price: None,
        underlying_price: None,
        mark_iv: None,
        bid_iv: None,
        ask_iv: None,
        ext: (),
    };
    assert_eq!(summary.validate(), Ok(()));

    let change = Lifecycle {
        header: at(1),
        change: LifecycleChange::SpecificationChanged(Revision(2)),
        effective: Timestamp(50),
        ext: (),
    };
    let halt = MarketStatus {
        header: at(1),
        status: TradingStatus::AuctionStarted(AuctionKind::Reopening),
        effective: Timestamp(1),
        ext: (),
    };
    assert!(change.effective_time() > halt.effective_time());
    let indication: AuctionIndication<P, Time> = AuctionIndication {
        header: at(1),
        price: Some(Price(1)),
        quantity: Some(Quantity(0)),
        ext: (),
    };
    assert_eq!(indication.validate(), Ok(()));
}
