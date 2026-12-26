//! Narrow traits. A computation asks only for what it reads.
//!
//! ```
//! use spectra_canonical::*;
//!
//! /// Needs a time and a quantity, nothing else.
//! fn volume_until<T: EventTime + Quantified>(
//!     events: &[T],
//!     end: Timestamp,
//! ) -> Option<<T::Repr as Repr>::Sum> {
//!     events
//!         .iter()
//!         .take_while(|e| e.event_time() < end)
//!         .try_fold(Default::default(), |sum, e| T::Repr::accumulate(sum, e.quantity().0))
//! }
//! ```

use crate::context::StreamKey;
use crate::events::depth::{DepthKind, SequenceRange};
use crate::events::{BookSide, Side};
use crate::header::EventFlags;
use crate::numeric::{Price, Quantity, Rate, Repr, Sequence, Timestamp};

pub trait EventTime {
    fn event_time(&self) -> Timestamp;
}

/// When the venue sent the record; a causal bound for research.
pub trait Published {
    fn publication_time(&self) -> Option<Timestamp>;
}

pub trait Received {
    fn receive_time(&self) -> Option<Timestamp>;
}

pub trait Sequenced {
    fn sequence(&self) -> Option<Sequence>;
}

pub trait SourceOrdinal {
    fn ordinal(&self) -> u64;
}

pub trait Flagged {
    fn flags(&self) -> EventFlags;
}

pub trait InstrumentIdentity {
    fn stream_key(&self) -> StreamKey;
}

/// When a stated value takes effect, which may differ from when it was observed.
pub trait Effective {
    fn effective_time(&self) -> Timestamp;
}

pub trait Priced {
    type Repr: Repr;
    fn price(&self) -> Price<Self::Repr>;
}

pub trait Quantified {
    type Repr: Repr;
    fn quantity(&self) -> Quantity<Self::Repr>;
}

/// The side that crossed the spread.
pub trait AggressorSide {
    fn aggressor_side(&self) -> Side;
}

/// Each value is one execution, not an aggregate of several.
pub trait IndividualExecution {}

pub trait TradeIdentified {
    type Id;
    fn trade_id(&self) -> Self::Id;
}

pub trait RateView {
    type Repr: Repr;
    fn rate(&self) -> Rate<Self::Repr>;
}

/// One complete depth message. Its levels apply together or not at all.
pub trait DepthUpdates {
    type Level;
    fn kind(&self) -> DepthKind;
    fn sequence_range(&self) -> SequenceRange;
    fn levels(&self) -> &[Self::Level];
}

/// A record about one side of a book.
pub trait Sided {
    fn book_side(&self) -> BookSide;
}
