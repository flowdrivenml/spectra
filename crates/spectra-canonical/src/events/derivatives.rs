//! Derivative market state. The header's time is when the value was observed,
//! its publication time when the venue sent it, and an `effective` field when
//! it takes effect. Research may use a value only from the first two.

use crate::capability::*;
use crate::events::Side;
use crate::numeric::{Notional, OptDuration, Price, Quantity, Rate};
use crate::profile::Profile;

header_types!();

/// Which price a liquidation record states.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LiquidationPrice {
    Fill,
    Bankruptcy,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SettlementKind {
    Daily,
    Final,
}

/// Contracts or units outstanding, in the stream's denomination.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct OpenInterest<P: Profile, H, X = ()> {
    pub header: H,
    pub quantity: Quantity<P::Quantity>,
    /// The venue's valuation, if given.
    pub value: Option<Notional<P::Notional>>,
    pub ext: X,
}

forward_header!(OpenInterest<P: Profile, H, X>);

/// The rate currently expected; it may still change.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FundingEstimate<P: Profile, H, X = ()> {
    pub header: H,
    pub rate: Rate<P::Rate>,
    /// The settlement it is an estimate for.
    pub applies_at: Timestamp,
    /// The funding period, when stated.
    pub interval: OptDuration,
    pub ext: X,
}

forward_header!(FundingEstimate<P: Profile, H, X>);

impl<P: Profile, H, X> RateView for FundingEstimate<P, H, X> {
    type Repr = P::Rate;
    fn rate(&self) -> Rate<P::Rate> {
        self.rate
    }
}

impl<P: Profile, H, X> Effective for FundingEstimate<P, H, X> {
    fn effective_time(&self) -> Timestamp {
        self.applies_at
    }
}

/// The rate that will be charged, once fixed.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FundingFinalized<P: Profile, H, X = ()> {
    pub header: H,
    pub rate: Rate<P::Rate>,
    pub effective: Timestamp,
    /// The funding period, when stated.
    pub interval: OptDuration,
    pub ext: X,
}

forward_header!(FundingFinalized<P: Profile, H, X>);

impl<P: Profile, H, X> RateView for FundingFinalized<P, H, X> {
    type Repr = P::Rate;
    fn rate(&self) -> Rate<P::Rate> {
        self.rate
    }
}

impl<P: Profile, H, X> Effective for FundingFinalized<P, H, X> {
    fn effective_time(&self) -> Timestamp {
        self.effective
    }
}

/// Funding was exchanged.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FundingSettlement<P: Profile, H, X = ()> {
    pub header: H,
    pub rate: Rate<P::Rate>,
    pub settled: Timestamp,
    pub mark_price: Option<Price<P::Price>>,
    pub ext: X,
}

forward_header!(FundingSettlement<P: Profile, H, X>);

impl<P: Profile, H, X> RateView for FundingSettlement<P, H, X> {
    type Repr = P::Rate;
    fn rate(&self) -> Rate<P::Rate> {
        self.rate
    }
}

impl<P: Profile, H, X> Effective for FundingSettlement<P, H, X> {
    fn effective_time(&self) -> Timestamp {
        self.settled
    }
}

/// The venue's valuation price.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MarkPrice<P: Profile, H, X = ()> {
    pub header: H,
    pub price: Price<P::Price>,
    pub ext: X,
}

forward_header!(MarkPrice<P: Profile, H, X>);

impl<P: Profile, H, X> Priced for MarkPrice<P, H, X> {
    type Repr = P::Price;
    fn price(&self) -> Price<P::Price> {
        self.price
    }
}

/// The underlying index value.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct IndexPrice<P: Profile, H, X = ()> {
    pub header: H,
    pub price: Price<P::Price>,
    pub ext: X,
}

forward_header!(IndexPrice<P: Profile, H, X>);

impl<P: Profile, H, X> Priced for IndexPrice<P, H, X> {
    type Repr = P::Price;
    fn price(&self) -> Price<P::Price> {
        self.price
    }
}

/// An official settlement price.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SettlementPrice<P: Profile, H, X = ()> {
    pub header: H,
    pub price: Price<P::Price>,
    pub effective: Timestamp,
    pub kind: SettlementKind,
    pub ext: X,
}

forward_header!(SettlementPrice<P: Profile, H, X>);

impl<P: Profile, H, X> Priced for SettlementPrice<P, H, X> {
    type Repr = P::Price;
    fn price(&self) -> Price<P::Price> {
        self.price
    }
}

impl<P: Profile, H, X> Effective for SettlementPrice<P, H, X> {
    fn effective_time(&self) -> Timestamp {
        self.effective
    }
}

/// A forced order. `side` is the side of that order: `Sell` closes a long.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Liquidation<P: Profile, H, X = ()> {
    pub header: H,
    pub side: Side,
    pub price: Price<P::Price>,
    pub quantity: Quantity<P::Quantity>,
    pub basis: LiquidationPrice,
    pub ext: X,
}

forward_header!(Liquidation<P: Profile, H, X>);

impl<P: Profile, H, X> Priced for Liquidation<P, H, X> {
    type Repr = P::Price;
    fn price(&self) -> Price<P::Price> {
        self.price
    }
}

impl<P: Profile, H, X> Quantified for Liquidation<P, H, X> {
    type Repr = P::Quantity;
    fn quantity(&self) -> Quantity<P::Quantity> {
        self.quantity
    }
}

impl<P: Profile, H, X> Quantified for OpenInterest<P, H, X> {
    type Repr = P::Quantity;
    fn quantity(&self) -> Quantity<P::Quantity> {
        self.quantity
    }
}
