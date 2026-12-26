//! Normalization operations that need only values and instrument context: no
//! job, filesystem, writer or configuration loader.
//!
//! [`TradeProcessor`](crate::formats::trades::TradeProcessor) decodes and
//! normalizes a source record; these encode the result into a canonical profile
//! and hand it to the caller.

use rust_decimal::Decimal;

use crate::formats::trades::DecodedTrade;
use crate::schema::NormalizedQuantity;
use spectra_canonical_v1::CanonicalProfile;
use spectra_canonical_v1::ContextTable;
use spectra_canonical_v1::DepthMessage;
use spectra_canonical_v1::DepthProcessingOutcome;
use spectra_canonical_v1::Level;
use spectra_canonical_v1::RepresentationError;
use spectra_canonical_v1::StreamKey;
use spectra_canonical_v1::TradeRecord;
use spectra_instruments::QuantityEncoding;

/// The quantity in the context's native unit.
fn native(
    unit: QuantityEncoding,
    base: Option<Decimal>,
    quote: Option<Decimal>,
    contracts: Option<Decimal>,
) -> Option<Decimal> {
    match unit {
        QuantityEncoding::Base => base,
        QuantityEncoding::Quote => quote,
        QuantityEncoding::Contracts => contracts,
    }
}

/// Encode one normalized trade. Only the native quantity is stored; derived
/// denominations are recomputed with
/// [`normalize_quantity`](crate::schema::normalize_quantity).
pub fn encode_trade<P: CanonicalProfile>(
    trade: &DecodedTrade,
    stream: StreamKey,
    contexts: &ContextTable,
) -> Result<TradeRecord<P::Price, P::Quantity>, RepresentationError> {
    let context = lookup(contexts, stream)?;
    check_effective(context, trade.event_timestamp_ns)?;
    let NormalizedQuantity {
        base,
        quote,
        contracts,
    } = trade.quantity.clone();
    let quantity =
        native(context.unit, base, quote, contracts).ok_or(RepresentationError::ContextMismatch)?;
    Ok(TradeRecord {
        stream,
        event_timestamp_ns: trade.event_timestamp_ns,
        system_timestamp_ns: trade.system_timestamp_ns,
        side: trade.side,
        price: P::encode_price(trade.price, context)?,
        quantity: P::encode_quantity(quantity, context)?,
        metadata: (),
    })
}

/// Encode one complete depth message. Every level is encoded before the message
/// exists, so a level that cannot be represented rejects the whole message.
pub fn encode_depth<P: CanonicalProfile>(
    outcome: &DepthProcessingOutcome,
    coverage: Option<u32>,
    stream: StreamKey,
    contexts: &ContextTable,
) -> Result<DepthMessage<P::Price, P::Quantity>, RepresentationError> {
    let context = lookup(contexts, stream)?;
    check_effective(context, outcome.source.event_timestamp_ns)?;
    let levels = outcome
        .events
        .iter()
        .map(|event| {
            let quantity = native(
                context.unit,
                event.quantity_base,
                event.quantity_quote,
                event.quantity_contracts,
            );
            Ok(Level {
                side: event.side,
                price: P::encode_price(event.price, context)?,
                quantity: quantity
                    .map(|value| P::encode_quantity(value, context))
                    .transpose()?,
                metadata: (),
            })
        })
        .collect::<Result<Vec<_>, RepresentationError>>()?;
    Ok(DepthMessage {
        stream,
        operation: outcome.operation,
        boundary: outcome.boundary,
        source: outcome.source.clone(),
        coverage,
        levels,
    })
}

fn lookup(
    contexts: &ContextTable,
    stream: StreamKey,
) -> Result<&spectra_canonical_v1::NumericContext, RepresentationError> {
    contexts
        .get(stream)
        .map(|context| &context.numeric)
        .ok_or(RepresentationError::ContextMismatch)
}

fn check_effective(
    context: &spectra_canonical_v1::NumericContext,
    timestamp_ns: i64,
) -> Result<(), RepresentationError> {
    match &context.effective {
        Some(range) if !range.contains(&timestamp_ns) => {
            Err(RepresentationError::OutsideEffectiveRange)
        }
        _ => Ok(()),
    }
}
