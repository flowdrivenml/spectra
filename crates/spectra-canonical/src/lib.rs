//! Spectra's canonical data layer: what market events mean and how their
//! numbers are represented.
//!
//! - [`numeric`]: exact values, representations and semantic units;
//! - [`profile`]: which representation each unit uses, and its scales;
//! - [`context`]: venues, instruments, specification revisions and streams;
//! - [`header`]: per-event times, ordering and identity;
//! - [`events`]: the event families;
//! - [`capability`]: the narrow traits computations ask for;
//! - [`validate`]: structural and numerical rules;
//! - [`batch`]: column and batch storage.
//!
//! Events are generic over a [`Profile`] and a header, so a stream carries only
//! the fields it needs. There is no universal event enum: a mixed stream
//! declares its own.
//!
//! Nothing here reads files, parses venue formats or selects anything at run
//! time.

pub mod batch;
pub mod capability;
pub mod context;
pub mod events;
pub mod header;
pub mod numeric;
pub mod profile;
pub mod validate;

pub use capability::*;
pub use header::{EventFlags, Keyed, Ordered, Recorded, Time};
pub use numeric::{
    DurationNs, Exact, ExactRepr, Greek, Notional, NumericError, OptDuration, OptSequence,
    OptTimestamp, Price, Quantity, Rate, Repr, Timestamp, Volatility,
};
#[cfg(feature = "decimal")]
pub use profile::DecimalProfile;
pub use profile::{CompactProfile, Increments, LightProfile, Profile, ResearchProfile, Scales};
