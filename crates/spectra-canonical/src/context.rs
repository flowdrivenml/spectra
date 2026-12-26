//! Descriptive data that events refer to by compact keys instead of repeating.

use crate::numeric::{Exact, NumericError, Timestamp};
use crate::profile::{Increments, Profile, Scales};

macro_rules! key {
    ($($name:ident($int:ty)),+ $(,)?) => {$(
        #[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Default)]
        pub struct $name(pub $int);
    )+};
}

key!(
    VenueId(u16),
    CurrencyId(u16),
    InstrumentKey(u32),
    StreamKey(u32),
    Revision(u32),
);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Venue {
    pub code: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Currency {
    pub code: String,
}

/// What is traded. Independent of the kind of event: an option has ordinary
/// trades and depth.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum InstrumentCategory {
    Spot,
    Perpetual,
    Future,
    Option,
    Equity,
    Index,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Instrument {
    pub venue: VenueId,
    pub symbol: String,
    pub category: InstrumentCategory,
    pub base: CurrencyId,
    pub quote: CurrencyId,
    /// The currency profit and loss settles in.
    pub settlement: CurrencyId,
}

/// The unit that the quantities of a stream count.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Denomination {
    Base,
    Quote,
    Contracts,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ContractStyle {
    Linear,
    Inverse,
    Quanto,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ContractSpec {
    pub style: ContractStyle,
    /// Amount of `currency` that one contract stands for.
    pub value: Exact,
    pub currency: CurrencyId,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OptionRight {
    Call,
    Put,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExerciseStyle {
    European,
    American,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OptionSpec {
    pub strike: Exact,
    pub right: OptionRight,
    pub exercise: ExerciseStyle,
}

/// The terms of an instrument during one period. A changed tick or lot size is
/// a new revision, never an edit.
#[derive(Debug, Clone, PartialEq)]
pub struct Specification {
    pub revision: Revision,
    /// Inclusive start; `None` means since listing.
    pub effective_from: Option<Timestamp>,
    /// Exclusive end; `None` means until further notice.
    pub effective_until: Option<Timestamp>,
    pub increments: Increments,
    pub denomination: Denomination,
    pub contract: Option<ContractSpec>,
    pub option: Option<OptionSpec>,
    /// For futures and options.
    pub expiry: Option<Timestamp>,
}

impl Specification {
    pub fn holds_at(&self, time: Timestamp) -> bool {
        self.effective_from.is_none_or(|from| from <= time)
            && self.effective_until.is_none_or(|until| time < until)
    }
}

/// One source of events: an instrument under one specification revision.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Stream {
    pub instrument: InstrumentKey,
    pub revision: Revision,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum ContextError {
    #[error("unknown {0}")]
    Unknown(&'static str),
    #[error("duplicate {0}")]
    Duplicate(&'static str),
    #[error("too many entries of one kind")]
    Full,
    #[error("invalid specification: {0}")]
    Specification(&'static str),
    #[error(transparent)]
    Numeric(#[from] NumericError),
}

/// All context of a run. Built once, then only read.
#[derive(Debug, Clone, Default)]
pub struct Catalog {
    venues: Vec<Venue>,
    currencies: Vec<Currency>,
    instruments: Vec<(Instrument, Vec<Specification>)>,
    streams: Vec<Stream>,
}

impl Catalog {
    pub fn add_venue(&mut self, code: &str) -> Result<VenueId, ContextError> {
        if self.venues.iter().any(|v| v.code == code) {
            return Err(ContextError::Duplicate("venue"));
        }
        let id = u16::try_from(self.venues.len()).map_err(|_| ContextError::Full)?;
        self.venues.push(Venue { code: code.into() });
        Ok(VenueId(id))
    }

    pub fn add_currency(&mut self, code: &str) -> Result<CurrencyId, ContextError> {
        if self.currencies.iter().any(|c| c.code == code) {
            return Err(ContextError::Duplicate("currency"));
        }
        let id = u16::try_from(self.currencies.len()).map_err(|_| ContextError::Full)?;
        self.currencies.push(Currency { code: code.into() });
        Ok(CurrencyId(id))
    }

    pub fn add_instrument(
        &mut self,
        instrument: Instrument,
    ) -> Result<InstrumentKey, ContextError> {
        self.venue(instrument.venue)
            .ok_or(ContextError::Unknown("venue"))?;
        for id in [instrument.base, instrument.quote, instrument.settlement] {
            self.currency(id).ok_or(ContextError::Unknown("currency"))?;
        }
        if self
            .instruments
            .iter()
            .any(|(i, _)| i.venue == instrument.venue && i.symbol == instrument.symbol)
        {
            return Err(ContextError::Duplicate("instrument"));
        }
        let key = u32::try_from(self.instruments.len()).map_err(|_| ContextError::Full)?;
        self.instruments.push((instrument, Vec::new()));
        Ok(InstrumentKey(key))
    }

    /// Revisions are added in order and their periods may not overlap.
    pub fn add_specification(
        &mut self,
        key: InstrumentKey,
        specification: Specification,
    ) -> Result<(), ContextError> {
        let (instrument, revisions) = self
            .instruments
            .get_mut(key.0 as usize)
            .ok_or(ContextError::Unknown("instrument"))?;
        let s = &specification;
        let terms_fit = if instrument.category == InstrumentCategory::Option {
            s.option.is_some() && s.expiry.is_some()
        } else {
            s.option.is_none()
        };
        if !terms_fit {
            return Err(ContextError::Specification(
                "exactly options carry option terms, and they need an expiry",
            ));
        }
        if s.contract.is_some_and(|c| c.value.mantissa() <= 0) {
            return Err(ContextError::Specification(
                "contract value must be positive",
            ));
        }
        if let (Some(from), Some(until)) = (s.effective_from, s.effective_until)
            && from >= until
        {
            return Err(ContextError::Specification("empty effective period"));
        }
        if let Some(last) = revisions.last() {
            if s.revision <= last.revision {
                return Err(ContextError::Specification("revisions must increase"));
            }
            match (last.effective_until, s.effective_from) {
                (Some(until), Some(from)) if until <= from => {}
                _ => return Err(ContextError::Specification("effective periods overlap")),
            }
        }
        revisions.push(specification);
        Ok(())
    }

    pub fn add_stream(&mut self, stream: Stream) -> Result<StreamKey, ContextError> {
        self.specification(stream.instrument, stream.revision)
            .ok_or(ContextError::Unknown("specification"))?;
        if self.streams.iter().any(|s| s.name == stream.name) {
            return Err(ContextError::Duplicate("stream"));
        }
        let key = u32::try_from(self.streams.len()).map_err(|_| ContextError::Full)?;
        self.streams.push(stream);
        Ok(StreamKey(key))
    }

    pub fn venue(&self, id: VenueId) -> Option<&Venue> {
        self.venues.get(usize::from(id.0))
    }

    pub fn currency(&self, id: CurrencyId) -> Option<&Currency> {
        self.currencies.get(usize::from(id.0))
    }

    pub fn instrument(&self, key: InstrumentKey) -> Option<&Instrument> {
        self.instruments.get(key.0 as usize).map(|(i, _)| i)
    }

    pub fn specification(&self, key: InstrumentKey, revision: Revision) -> Option<&Specification> {
        let (_, revisions) = self.instruments.get(key.0 as usize)?;
        revisions.iter().find(|s| s.revision == revision)
    }

    /// The revision in force at `time`.
    pub fn specification_at(&self, key: InstrumentKey, time: Timestamp) -> Option<&Specification> {
        let (_, revisions) = self.instruments.get(key.0 as usize)?;
        revisions.iter().find(|s| s.holds_at(time))
    }

    pub fn stream(&self, key: StreamKey) -> Option<&Stream> {
        self.streams.get(key.0 as usize)
    }

    /// The encoding context of a stream. Resolve once, before the event loop.
    pub fn scales<P: Profile>(&self, key: StreamKey) -> Result<Scales<P>, ContextError> {
        let stream = self.stream(key).ok_or(ContextError::Unknown("stream"))?;
        let specification = self
            .specification(stream.instrument, stream.revision)
            .ok_or(ContextError::Unknown("specification"))?;
        Ok(Scales::new(&specification.increments)?)
    }
}
