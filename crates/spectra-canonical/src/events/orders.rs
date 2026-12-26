//! L3 depth: individual orders.

use crate::events::BookSide;
use crate::numeric::{Price, Quantity};
use crate::profile::Profile;

header_types!();

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum OrderAction<P: Profile> {
    Add {
        side: BookSide,
        price: Price<P::Price>,
        quantity: Quantity<P::Quantity>,
    },
    /// The fields that changed; `quantity` is the new remaining quantity.
    Modify {
        price: Option<Price<P::Price>>,
        quantity: Option<Quantity<P::Quantity>>,
    },
    /// `None` cancels all that remains, `Some` that much.
    Cancel {
        quantity: Option<Quantity<P::Quantity>>,
    },
    /// A resting order was filled by `quantity`.
    Execute {
        quantity: Quantity<P::Quantity>,
        /// Only when it differs from the order's price.
        price: Option<Price<P::Price>>,
        match_id: Option<u64>,
    },
    /// Every order of the stream is gone; `order_id` has no meaning.
    Clear,
}

/// One change to one order. `I` is the venue's order identifier.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct OrderEvent<P: Profile, H, I = u64, X = ()> {
    pub header: H,
    pub order_id: I,
    pub action: OrderAction<P>,
    pub ext: X,
}

forward_header!(OrderEvent<P: Profile, H, I, X>);
