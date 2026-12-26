//! Option observations. Strike, expiry and right are context
//! ([`OptionSpec`](crate::context::OptionSpec)), and option trades and depth are
//! ordinary ones.

use crate::numeric::{Greek, Price, Volatility};
use crate::profile::Profile;

header_types!();

/// What an implied volatility was derived from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IvKind {
    Trade,
    Mark,
    Bid,
    Ask,
}

/// The sensitivities a venue reports, in its own units and conventions.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GreekValues<P: Profile> {
    pub delta: Option<Greek<P::Greek>>,
    pub gamma: Option<Greek<P::Greek>>,
    pub vega: Option<Greek<P::Greek>>,
    pub theta: Option<Greek<P::Greek>>,
    pub rho: Option<Greek<P::Greek>>,
}

/// One implied volatility.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct IvObservation<P: Profile, H, X = ()> {
    pub header: H,
    pub kind: IvKind,
    pub value: Volatility<P::Volatility>,
    pub ext: X,
}

forward_header!(IvObservation<P: Profile, H, X>);

/// Sensitivities at one instant.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Greeks<P: Profile, H, X = ()> {
    pub header: H,
    pub values: GreekValues<P>,
    pub underlying_price: Option<Price<P::Price>>,
    pub ext: X,
}

forward_header!(Greeks<P: Profile, H, X>);

/// A venue's periodic summary of one option.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct OptionSummary<P: Profile, H, X = ()> {
    pub header: H,
    pub mark_price: Option<Price<P::Price>>,
    pub underlying_price: Option<Price<P::Price>>,
    pub mark_iv: Option<Volatility<P::Volatility>>,
    pub bid_iv: Option<Volatility<P::Volatility>>,
    pub ask_iv: Option<Volatility<P::Volatility>>,
    pub ext: X,
}

forward_header!(OptionSummary<P: Profile, H, X>);
