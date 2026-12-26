//! Extending the canonical layer from outside the crate: a profile, a metadata
//! extension, an event, a capability and a mixed stream.

use spectra_canonical::events::{Side, Trade, TradeFlags};
use spectra_canonical::validate::{Validate, Violation};
use spectra_canonical::*;

// -- A numerical profile: narrow prices, wide quantities. --------------------

#[derive(Debug, Clone, Copy, PartialEq)]
struct AltcoinProfile;

impl Profile for AltcoinProfile {
    const NAME: &'static str = "altcoin";
    type Price = i32;
    type Quantity = i64;
    type Notional = i128;
    type Rate = i64;
    type Volatility = i32;
    type Greek = f64;
}

// -- A metadata extension: a field one venue adds to its trades. -------------

#[derive(Debug, Clone, Copy, PartialEq)]
struct MakerFee {
    rate_bps: i16,
}

// -- A new event, with the capabilities that describe it. --------------------

/// Money held by a venue's insurance fund.
#[derive(Debug, Clone, Copy, PartialEq)]
struct InsuranceFund<P: Profile, H> {
    header: H,
    balance: Notional<P::Notional>,
}

impl<P: Profile, H: EventTime> EventTime for InsuranceFund<P, H> {
    fn event_time(&self) -> Timestamp {
        self.header.event_time()
    }
}

impl<P: Profile, H> Validate for InsuranceFund<P, H> {
    fn validate(&self) -> Result<(), Violation> {
        match self.balance.0.sign() {
            Some(std::cmp::Ordering::Less) => Err(Violation::Negative("balance")),
            Some(_) => Ok(()),
            None => Err(Violation::NotFinite("balance")),
        }
    }
}

// -- A new capability, and a computation that requires it. -------------------

trait MakerFeeView {
    fn maker_fee_bps(&self) -> i16;
}

impl<P: Profile, H> MakerFeeView for Trade<P, H, MakerFee> {
    fn maker_fee_bps(&self) -> i16 {
        self.ext.rate_bps
    }
}

fn highest_fee(trades: &[impl MakerFeeView]) -> Option<i16> {
    trades.iter().map(MakerFeeView::maker_fee_bps).max()
}

// -- A mixed stream declares exactly the events it can contain. --------------

enum Input {
    Trade(Trade<AltcoinProfile, Time, MakerFee>),
    Fund(InsuranceFund<AltcoinProfile, Time>),
}

impl EventTime for Input {
    fn event_time(&self) -> Timestamp {
        match self {
            Self::Trade(event) => event.event_time(),
            Self::Fund(event) => event.event_time(),
        }
    }
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let increments = Increments::new(Exact::parse("0.0001")?, Some(Exact::parse("1")?))?;
    let scales = Scales::<AltcoinProfile>::new(&increments)?;
    let trade = Trade {
        header: Time {
            event_time: Timestamp(1),
        },
        price: Price::encode(Exact::parse("0.5012")?, &scales.price)?,
        quantity: Quantity::encode(Exact::from(250), &scales.quantity)?,
        side: Side::Buy,
        flags: TradeFlags::UNKNOWN,
        ext: MakerFee { rate_bps: 2 },
    };
    trade.validate()?;
    assert_eq!(trade.price.0, 5012);
    assert_eq!(highest_fee(&[trade]), Some(2));

    let fund = InsuranceFund::<AltcoinProfile, _> {
        header: Time {
            event_time: Timestamp(2),
        },
        balance: Notional::encode(Exact::from(1_000_000), &scales.notional)?,
    };
    fund.validate()?;

    let stream = [Input::Trade(trade), Input::Fund(fund)];
    assert!(stream.is_sorted_by_key(EventTime::event_time));
    println!("{} events", stream.len());
    Ok(())
}
