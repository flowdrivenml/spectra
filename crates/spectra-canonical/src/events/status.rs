//! Instrument lifecycle and market status.

use crate::capability::Effective;
use crate::context::Revision;
use crate::numeric::{Price, Quantity};
use crate::profile::Profile;

header_types!();

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LifecycleChange {
    Listed,
    Expired,
    Delisted,
    /// The terms of `Revision` apply from the effective time.
    SpecificationChanged(Revision),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AuctionKind {
    Opening,
    Closing,
    Reopening,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TradingStatus {
    Halted,
    Resumed,
    AuctionStarted(AuctionKind),
    AuctionEnded(AuctionKind),
}

/// An instrument changed. The header's time is when this was announced.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Lifecycle<H, X = ()> {
    pub header: H,
    pub change: LifecycleChange,
    pub effective: Timestamp,
    pub ext: X,
}

/// Trading stopped, started or moved into an auction.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MarketStatus<H, X = ()> {
    pub header: H,
    pub status: TradingStatus,
    pub effective: Timestamp,
    pub ext: X,
}

/// What an auction would do if it ended now.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct AuctionIndication<P: Profile, H, X = ()> {
    pub header: H,
    pub price: Option<Price<P::Price>>,
    pub quantity: Option<Quantity<P::Quantity>>,
    pub ext: X,
}

forward_header!(Lifecycle<H, X>);
forward_header!(MarketStatus<H, X>);
forward_header!(AuctionIndication<P: Profile, H, X>);

impl<H, X> Effective for Lifecycle<H, X> {
    fn effective_time(&self) -> Timestamp {
        self.effective
    }
}
impl<H, X> Effective for MarketStatus<H, X> {
    fn effective_time(&self) -> Timestamp {
        self.effective
    }
}
