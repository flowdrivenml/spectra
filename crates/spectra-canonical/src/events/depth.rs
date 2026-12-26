//! L2 depth: price levels, and complete messages of them.

use std::marker::PhantomData;
use std::num::NonZeroU32;

use crate::capability::DepthUpdates;
use crate::events::BookSide;
use crate::numeric::{OptSequence, Price, Quantity};
use crate::profile::Profile;

header_types!();

/// What happens at one price. Deletion and an unreported quantity differ.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum LevelChange<T> {
    /// The quantity now resting; positive.
    Set(Quantity<T>),
    /// A signed change to the resting quantity.
    Add(Quantity<T>),
    /// The level no longer exists.
    Delete,
    /// The level is listed but its quantity was not given.
    Unknown,
}

/// Extension: how many orders rest at the level.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct OrderCount(pub Option<NonZeroU32>);

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Level<P: Profile, C = ()> {
    pub price: Price<P::Price>,
    pub change: LevelChange<P::Quantity>,
    pub side: BookSide,
    pub extra: C,
}

impl<P: Profile> Level<P> {
    pub fn new(side: BookSide, price: Price<P::Price>, change: LevelChange<P::Quantity>) -> Self {
        Self {
            price,
            change,
            side,
            extra: (),
        }
    }
}

/// What a message means for the book.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DepthKind {
    /// Replaces the whole book.
    Snapshot,
    /// Levels carry resulting quantities.
    Absolute,
    /// Levels carry signed changes.
    Relative,
    /// Replaces the best `per_side` levels; says nothing about other prices.
    Bounded { per_side: NonZeroU32 },
    /// The book is no longer known; rebuild from a later snapshot.
    Reset,
}

/// The sequence numbers a message covers and follows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct SequenceRange {
    pub first: OptSequence,
    pub last: OptSequence,
    /// The `last` of the message this one follows, when the venue gives it.
    pub previous: OptSequence,
}

/// One source message. Its levels keep their order and apply together.
///
/// `S` is any level storage: `Vec`, `[_; N]`, a borrowed slice or a
/// fixed-capacity vector.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DepthMessage<P: Profile, H, S, C = (), X = ()> {
    pub header: H,
    pub kind: DepthKind,
    pub sequence: SequenceRange,
    pub levels: S,
    pub ext: X,
    marker: PhantomData<fn() -> (P, C)>,
}

impl<P: Profile, H, S: AsRef<[Level<P, C>]>, C> DepthMessage<P, H, S, C> {
    pub fn new(header: H, kind: DepthKind, sequence: SequenceRange, levels: S) -> Self {
        Self::with_extension(header, kind, sequence, levels, ())
    }
}

impl<P: Profile, H, S: AsRef<[Level<P, C>]>, C, X> DepthMessage<P, H, S, C, X> {
    pub fn with_extension(
        header: H,
        kind: DepthKind,
        sequence: SequenceRange,
        levels: S,
        ext: X,
    ) -> Self {
        Self {
            header,
            kind,
            sequence,
            levels,
            ext,
            marker: PhantomData,
        }
    }
}

impl<P: Profile, H, S: AsRef<[Level<P, C>]>, C, X> DepthUpdates for DepthMessage<P, H, S, C, X> {
    type Level = Level<P, C>;
    fn kind(&self) -> DepthKind {
        self.kind
    }
    fn sequence_range(&self) -> SequenceRange {
        self.sequence
    }
    fn levels(&self) -> &[Level<P, C>] {
        self.levels.as_ref()
    }
}

/// For feeds whose message is a single level. Do not split a larger message
/// into these: that loses atomicity.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LevelUpdate<P: Profile, H, C = ()> {
    pub header: H,
    pub level: Level<P, C>,
}

forward_header!(LevelUpdate<P: Profile, H, C>);

macro_rules! message_header {
    ($($trait:ident, $method:ident, $out:ty;)+) => {$(
        impl<P: Profile, H: crate::capability::$trait, S, C, X> crate::capability::$trait
            for DepthMessage<P, H, S, C, X>
        {
            fn $method(&self) -> $out {
                self.header.$method()
            }
        }
    )+};
}
message_header! {
    EventTime, event_time, Timestamp;
    Published, publication_time, Option<Timestamp>;
    Received, receive_time, Option<Timestamp>;
    Sequenced, sequence, Option<Sequence>;
    SourceOrdinal, ordinal, u64;
    Flagged, flags, EventFlags;
    InstrumentIdentity, stream_key, StreamKey;
}
