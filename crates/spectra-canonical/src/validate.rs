//! Structural and numerical rules that need no context beyond the record.
//!
//! Prices are required to be positive. Venues with negative prices (some
//! futures and spreads) need their own check.

use std::cmp::Ordering;

use crate::capability::DepthUpdates;
use crate::events::*;
use crate::numeric::{Greek, Price, Quantity, Repr, Volatility};
use crate::profile::Profile;

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum Violation {
    #[error("{0} is not finite")]
    NotFinite(&'static str),
    #[error("{0} must be positive")]
    NotPositive(&'static str),
    #[error("{0} must not be negative")]
    Negative(&'static str),
    #[error("level {index}: this change is not allowed in this kind of message")]
    ChangeKind { index: usize },
    #[error("level {index}: price repeats on one side")]
    DuplicatePrice { index: usize },
    #[error("a reset carries no levels")]
    ResetWithLevels,
    #[error("more levels per side than the declared bound")]
    OverBound,
    #[error("sequence range ends before it starts")]
    SequenceOrder,
}

pub trait Validate {
    fn validate(&self) -> Result<(), Violation>;
}

fn sign<T: Repr>(value: T, name: &'static str) -> Result<Ordering, Violation> {
    value.sign().ok_or(Violation::NotFinite(name))
}

fn positive<T: Repr>(value: T, name: &'static str) -> Result<(), Violation> {
    (sign(value, name)? == Ordering::Greater)
        .then_some(())
        .ok_or(Violation::NotPositive(name))
}

fn not_negative<T: Repr>(value: T, name: &'static str) -> Result<(), Violation> {
    (sign(value, name)? != Ordering::Less)
        .then_some(())
        .ok_or(Violation::Negative(name))
}

fn price<T: Repr>(price: Price<T>) -> Result<(), Violation> {
    positive(price.0, "price")
}

fn quantity<T: Repr>(quantity: Quantity<T>) -> Result<(), Violation> {
    positive(quantity.0, "quantity")
}

fn volatility<T: Repr>(value: Option<Volatility<T>>) -> Result<(), Violation> {
    value.map_or(Ok(()), |v| not_negative(v.0, "volatility"))
}

fn optional_price<T: Repr>(value: Option<Price<T>>) -> Result<(), Violation> {
    value.map_or(Ok(()), price)
}

fn finite_greek<T: Repr>(value: Option<Greek<T>>) -> Result<(), Violation> {
    value.map_or(Ok(()), |v| sign(v.0, "greek").map(drop))
}

macro_rules! validate {
    ($([$($generics:tt)*] $type:ty, |$value:ident| $body:expr;)+) => {$(
        impl<$($generics)*> Validate for $type {
            fn validate(&self) -> Result<(), Violation> {
                let $value = self;
                $body
            }
        }
    )+};
}

fn book_level<P: Profile>(level: &Option<BookLevel<P>>) -> Result<(), Violation> {
    let Some(level) = level else { return Ok(()) };
    price(level.price)?;
    level.quantity.map_or(Ok(()), quantity)
}

validate! {
    [P: Profile, H, X] Trade<P, H, X>, |t| { price(t.price)?; quantity(t.quantity) };
    [P: Profile, H, X] AggregatedTrade<P, H, X>, |t| { price(t.price)?; quantity(t.quantity) };
    [P: Profile, H, X] BestBidOffer<P, H, X>, |q| { book_level(&q.bid)?; book_level(&q.ask) };
    [P: Profile, H, X] TopOfBook<P, H, X>, |q| book_level(&q.best);
    [P: Profile, H, C] LevelUpdate<P, H, C>, |u| level(&u.level, None, 0);
    [P: Profile, H, I, X] OrderEvent<P, H, I, X>, |e| match e.action {
        OrderAction::Add { price: p, quantity: q, .. } => { price(p)?; quantity(q) }
        OrderAction::Modify { price: p, quantity: q } => {
            optional_price(p)?;
            q.map_or(Ok(()), quantity)
        }
        OrderAction::Cancel { quantity: q } => q.map_or(Ok(()), quantity),
        OrderAction::Execute { quantity: q, price: p, .. } => { quantity(q)?; optional_price(p) }
        OrderAction::Clear => Ok(()),
    };
    [P: Profile, H, X] OpenInterest<P, H, X>, |o| {
        not_negative(o.quantity.0, "open interest")?;
        o.value.map_or(Ok(()), |v| not_negative(v.0, "value"))
    };
    [P: Profile, H, X] FundingEstimate<P, H, X>, |f| sign(f.rate.0, "rate").map(drop);
    [P: Profile, H, X] FundingFinalized<P, H, X>, |f| sign(f.rate.0, "rate").map(drop);
    [P: Profile, H, X] FundingSettlement<P, H, X>, |f| {
        sign(f.rate.0, "rate")?;
        optional_price(f.mark_price)
    };
    [P: Profile, H, X] MarkPrice<P, H, X>, |m| price(m.price);
    [P: Profile, H, X] IndexPrice<P, H, X>, |i| price(i.price);
    [P: Profile, H, X] SettlementPrice<P, H, X>, |s| price(s.price);
    [P: Profile, H, X] Liquidation<P, H, X>, |l| { price(l.price)?; quantity(l.quantity) };
    [P: Profile, H, X] IvObservation<P, H, X>, |o| volatility(Some(o.value));
    [P: Profile, H, X] Greeks<P, H, X>, |g| {
        let v = &g.values;
        for greek in [v.delta, v.gamma, v.vega, v.theta, v.rho] {
            finite_greek(greek)?;
        }
        optional_price(g.underlying_price)
    };
    [P: Profile, H, X] OptionSummary<P, H, X>, |s| {
        optional_price(s.mark_price)?;
        optional_price(s.underlying_price)?;
        volatility(s.mark_iv)?;
        volatility(s.bid_iv)?;
        volatility(s.ask_iv)
    };
    [P: Profile, H, X] AuctionIndication<P, H, X>, |a| {
        optional_price(a.price)?;
        a.quantity.map_or(Ok(()), |q| not_negative(q.0, "quantity"))
    };
}

/// `kind` is `None` for a level that stands alone.
fn level<P: Profile, C>(
    level: &Level<P, C>,
    kind: Option<DepthKind>,
    index: usize,
) -> Result<(), Violation> {
    price(level.price)?;
    let allowed = match level.change {
        LevelChange::Set(q) => {
            quantity(q)?;
            kind != Some(DepthKind::Relative)
        }
        LevelChange::Add(q) => {
            sign(q.0, "quantity change")?;
            matches!(kind, None | Some(DepthKind::Relative))
        }
        LevelChange::Delete => {
            matches!(kind, None | Some(DepthKind::Absolute | DepthKind::Relative))
        }
        LevelChange::Unknown => kind != Some(DepthKind::Relative),
    };
    allowed.then_some(()).ok_or(Violation::ChangeKind { index })
}

/// Checks whole depth messages. It keeps a work buffer, so checking does not
/// allocate once the buffer has grown to the largest message.
#[derive(Debug, Default)]
pub struct DepthValidator {
    order: Vec<usize>,
}

impl DepthValidator {
    pub fn with_capacity(levels: usize) -> Self {
        Self {
            order: Vec::with_capacity(levels),
        }
    }

    pub fn validate<P: Profile, C>(
        &mut self,
        message: &impl DepthUpdates<Level = Level<P, C>>,
    ) -> Result<(), Violation> {
        let levels = message.levels();
        let kind = message.kind();
        let range = message.sequence_range();
        if let (Some(first), Some(last)) = (range.first.get(), range.last.get())
            && first > last
        {
            return Err(Violation::SequenceOrder);
        }
        if kind == DepthKind::Reset && !levels.is_empty() {
            return Err(Violation::ResetWithLevels);
        }
        if let DepthKind::Bounded { per_side } = kind {
            let bids = levels.iter().filter(|l| l.side == BookSide::Bid).count();
            if bids.max(levels.len() - bids) > per_side.get() as usize {
                return Err(Violation::OverBound);
            }
        }
        for (index, item) in levels.iter().enumerate() {
            level(item, Some(kind), index)?;
        }
        // Prices are finite and positive here, so they order totally.
        self.order.clear();
        self.order.extend(0..levels.len());
        let key = |i: usize| (levels[i].side, levels[i].price.0);
        let compare = |a: usize, b: usize| {
            key(a)
                .partial_cmp(&key(b))
                .unwrap_or(Ordering::Equal)
                .then(a.cmp(&b))
        };
        self.order.sort_unstable_by(|&a, &b| compare(a, b));
        for pair in self.order.windows(2) {
            if key(pair[0]) == key(pair[1]) {
                return Err(Violation::DuplicatePrice { index: pair[1] });
            }
        }
        Ok(())
    }
}
