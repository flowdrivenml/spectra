//! Best prices.

use crate::events::BookSide;
use crate::numeric::{Price, Quantity};
use crate::profile::Profile;

header_types!();

/// A price and, when the venue gives it, the quantity resting there.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct BookLevel<P: Profile> {
    pub price: Price<P::Price>,
    pub quantity: Option<Quantity<P::Quantity>>,
}

/// Both sides as of one instant. `None` means that side has no quote.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct BestBidOffer<P: Profile, H, X = ()> {
    pub header: H,
    pub bid: Option<BookLevel<P>>,
    pub ask: Option<BookLevel<P>>,
    pub ext: X,
}

/// The best level of one side; the other side is unaffected.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TopOfBook<P: Profile, H, X = ()> {
    pub header: H,
    pub side: BookSide,
    /// `None`: the side is now empty.
    pub best: Option<BookLevel<P>>,
    pub ext: X,
}

forward_header!(BestBidOffer<P: Profile, H, X>);
forward_header!(TopOfBook<P: Profile, H, X>);

impl<P: Profile, H, X> BestBidOffer<P, H, X> {
    /// Venues do publish crossed or locked quotes; it is not a validation error.
    pub fn is_crossed(&self) -> bool {
        matches!((&self.bid, &self.ask), (Some(b), Some(a)) if b.price.0 >= a.price.0)
    }
}

impl<P: Profile, H, X> crate::capability::Sided for TopOfBook<P, H, X> {
    fn book_side(&self) -> BookSide {
        self.side
    }
}
