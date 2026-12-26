//! What every event says about itself. Choose the smallest header that carries
//! what the computation needs.
//!
//! | Header | Bytes | Adds |
//! | --- | --- | --- |
//! | [`Time`] | 8 | event time |
//! | [`Ordered`] | 16 | source ordinal |
//! | [`Recorded`] | 48 | publication and receive times, sequence, flags |
//! | [`Keyed<H>`] | `H` + 8 | stream key, for mixed streams |

use crate::capability::*;
use crate::context::StreamKey;
use crate::numeric::{OptSequence, OptTimestamp, Sequence, Timestamp};

/// Bits describing how a record was obtained.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct EventFlags(pub u16);

impl EventFlags {
    /// Produced by processing, not sent by the venue.
    pub const SYNTHETIC: Self = Self(1);
    /// Delivered again after a reconnect or in a later archive.
    pub const REPLAYED: Self = Self(2);
    /// Data is known to be missing before this event.
    pub const AFTER_GAP: Self = Self(4);
    /// The event time was not given by the venue.
    pub const DERIVED_TIME: Self = Self(8);

    pub fn contains(self, other: Self) -> bool {
        self.0 & other.0 == other.0
    }
    pub fn with(self, other: Self) -> Self {
        Self(self.0 | other.0)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Time {
    /// When the venue says it happened.
    pub event_time: Timestamp,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Ordered {
    pub event_time: Timestamp,
    /// Position in the source, which orders events of equal time.
    pub ordinal: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Recorded {
    pub event_time: Timestamp,
    /// When the venue says it sent the record.
    pub publication_time: OptTimestamp,
    /// When the recorder received it.
    pub receive_time: OptTimestamp,
    pub sequence: OptSequence,
    pub ordinal: u64,
    pub flags: EventFlags,
}

/// Any header together with its stream.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Keyed<H> {
    pub stream: StreamKey,
    pub header: H,
}

macro_rules! event_time {
    ($($header:ty),+) => {$(
        impl EventTime for $header {
            fn event_time(&self) -> Timestamp {
                self.event_time
            }
        }
    )+};
}
event_time!(Time, Ordered, Recorded);

macro_rules! source_ordinal {
    ($($header:ty),+) => {$(
        impl SourceOrdinal for $header {
            fn ordinal(&self) -> u64 {
                self.ordinal
            }
        }
    )+};
}
source_ordinal!(Ordered, Recorded);

impl Published for Recorded {
    fn publication_time(&self) -> Option<Timestamp> {
        self.publication_time.get()
    }
}
impl Received for Recorded {
    fn receive_time(&self) -> Option<Timestamp> {
        self.receive_time.get()
    }
}
impl Sequenced for Recorded {
    fn sequence(&self) -> Option<Sequence> {
        self.sequence.get()
    }
}
impl Flagged for Recorded {
    fn flags(&self) -> EventFlags {
        self.flags
    }
}

impl<H> InstrumentIdentity for Keyed<H> {
    fn stream_key(&self) -> StreamKey {
        self.stream
    }
}
impl<H: EventTime> EventTime for Keyed<H> {
    fn event_time(&self) -> Timestamp {
        self.header.event_time()
    }
}
impl<H: SourceOrdinal> SourceOrdinal for Keyed<H> {
    fn ordinal(&self) -> u64 {
        self.header.ordinal()
    }
}
impl<H: Published> Published for Keyed<H> {
    fn publication_time(&self) -> Option<Timestamp> {
        self.header.publication_time()
    }
}
impl<H: Received> Received for Keyed<H> {
    fn receive_time(&self) -> Option<Timestamp> {
        self.header.receive_time()
    }
}
impl<H: Sequenced> Sequenced for Keyed<H> {
    fn sequence(&self) -> Option<Sequence> {
        self.header.sequence()
    }
}
impl<H: Flagged> Flagged for Keyed<H> {
    fn flags(&self) -> EventFlags {
        self.header.flags()
    }
}
