use rust_decimal::Decimal;

use crate::schema::normalize_quantity;
use spectra_book::BookChange;
use spectra_book::BookLevel;
use spectra_book::BookStore;
use spectra_canonical_v1::BookSide;
use spectra_core::error::Result;
use spectra_instruments::InstrumentSpec;
use spectra_instruments::QuantityEncoding;

use super::transforms::ExtractedLevel;

pub(super) fn apply_absolute_update_observed(
    book: &mut BookStore,
    bids: Vec<ExtractedLevel>,
    asks: Vec<ExtractedLevel>,
    encoding: QuantityEncoding,
    instrument: &InstrumentSpec,
    trace: &mut spectra_core::IntegrityObservationTrace,
) -> Result<Vec<BookChange>> {
    let has_levels = !bids.is_empty() || !asks.is_empty();
    let mut updates = Vec::with_capacity(bids.len() + asks.len());

    for level in bids {
        updates.push(normalize_update(
            BookSide::Bid,
            level,
            encoding,
            instrument,
        )?);
    }

    for level in asks {
        updates.push(normalize_update(
            BookSide::Ask,
            level,
            encoding,
            instrument,
        )?);
    }

    if has_levels {
        trace.passed(spectra_core::IntegrityCategory::TransformationFailure);
    }
    let result = book.apply_batch(updates);
    if result.is_ok() {
        trace.passed(spectra_core::IntegrityCategory::InvalidRecord);
    }
    result
}

fn normalize_update(
    side: BookSide,
    level: ExtractedLevel,
    encoding: QuantityEncoding,
    instrument: &InstrumentSpec,
) -> Result<BookChange> {
    let quantity = if level.quantity == Decimal::ZERO {
        // A zero native quantity removes the level.
        //
        // All normalized representations are zero for a deletion.
        // The authoritative native representation remains present.
        let (base, quote, contracts) = match encoding {
            QuantityEncoding::Base => (Some(Decimal::ZERO), Some(Decimal::ZERO), None),
            QuantityEncoding::Quote => (Some(Decimal::ZERO), Some(Decimal::ZERO), None),
            QuantityEncoding::Contracts => (None, None, Some(Decimal::ZERO)),
        };

        BookLevel {
            quantity_base: base,
            quantity_quote: quote,
            quantity_contracts: contracts,
            order_count: level.order_count.map(|_| 0),
        }
    } else {
        let quantity = normalize_quantity(level.quantity, level.price, encoding, instrument)?;

        BookLevel {
            quantity_base: quantity.base,
            quantity_quote: quantity.quote,
            quantity_contracts: quantity.contracts,
            order_count: level.order_count,
        }
    };

    Ok((side, level.price, quantity))
}
