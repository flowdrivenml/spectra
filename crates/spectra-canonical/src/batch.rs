//! Column and batch storage. Both reuse their buffers: after `clear`, pushing up
//! to the earlier size does not allocate.

use crate::capability::DepthUpdates;
use crate::events::*;
use crate::numeric::{Price, Quantity};
use crate::profile::Profile;

/// Trades as one column per field.
#[derive(Debug, Clone, PartialEq)]
pub struct TradeColumns<P: Profile, H, X = ()> {
    headers: Vec<H>,
    prices: Vec<Price<P::Price>>,
    quantities: Vec<Quantity<P::Quantity>>,
    sides: Vec<Side>,
    flags: Vec<TradeFlags>,
    ext: Vec<X>,
}

impl<P: Profile, H: Copy, X: Copy> TradeColumns<P, H, X> {
    pub fn with_capacity(capacity: usize) -> Self {
        Self {
            headers: Vec::with_capacity(capacity),
            prices: Vec::with_capacity(capacity),
            quantities: Vec::with_capacity(capacity),
            sides: Vec::with_capacity(capacity),
            flags: Vec::with_capacity(capacity),
            ext: Vec::with_capacity(capacity),
        }
    }

    pub fn push(&mut self, trade: Trade<P, H, X>) {
        self.headers.push(trade.header);
        self.prices.push(trade.price);
        self.quantities.push(trade.quantity);
        self.sides.push(trade.side);
        self.flags.push(trade.flags);
        self.ext.push(trade.ext);
    }

    pub fn get(&self, index: usize) -> Option<Trade<P, H, X>> {
        Some(Trade {
            header: *self.headers.get(index)?,
            price: self.prices[index],
            quantity: self.quantities[index],
            side: self.sides[index],
            flags: self.flags[index],
            ext: self.ext[index],
        })
    }

    pub fn len(&self) -> usize {
        self.headers.len()
    }
    pub fn is_empty(&self) -> bool {
        self.headers.is_empty()
    }
    pub fn headers(&self) -> &[H] {
        &self.headers
    }
    pub fn prices(&self) -> &[Price<P::Price>] {
        &self.prices
    }
    pub fn quantities(&self) -> &[Quantity<P::Quantity>] {
        &self.quantities
    }
    pub fn sides(&self) -> &[Side] {
        &self.sides
    }
    pub fn clear(&mut self) {
        self.headers.clear();
        self.prices.clear();
        self.quantities.clear();
        self.sides.clear();
        self.flags.clear();
        self.ext.clear();
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
struct Message<H> {
    header: H,
    kind: DepthKind,
    sequence: SequenceRange,
    end: usize,
}

/// Depth messages with all levels in one buffer. Message boundaries are kept.
#[derive(Debug, Clone, PartialEq)]
pub struct DepthBatch<P: Profile, H, C = ()> {
    messages: Vec<Message<H>>,
    levels: Vec<Level<P, C>>,
}

/// A message borrowed from a [`DepthBatch`].
pub type BorrowedDepth<'a, P, H, C = ()> = DepthMessage<P, H, &'a [Level<P, C>], C>;

impl<P: Profile, H: Copy, C: Copy> DepthBatch<P, H, C> {
    pub fn with_capacity(messages: usize, levels: usize) -> Self {
        Self {
            messages: Vec::with_capacity(messages),
            levels: Vec::with_capacity(levels),
        }
    }

    pub fn push<S: AsRef<[Level<P, C>]>, X>(&mut self, message: &DepthMessage<P, H, S, C, X>) {
        self.levels.extend_from_slice(message.levels());
        self.messages.push(Message {
            header: message.header,
            kind: message.kind,
            sequence: message.sequence,
            end: self.levels.len(),
        });
    }

    pub fn get(&self, index: usize) -> Option<BorrowedDepth<'_, P, H, C>> {
        let message = self.messages.get(index)?;
        let start = index.checked_sub(1).map_or(0, |i| self.messages[i].end);
        Some(DepthMessage::with_extension(
            message.header,
            message.kind,
            message.sequence,
            &self.levels[start..message.end],
            (),
        ))
    }

    pub fn iter(&self) -> impl Iterator<Item = BorrowedDepth<'_, P, H, C>> {
        (0..self.len()).filter_map(|i| self.get(i))
    }
    pub fn len(&self) -> usize {
        self.messages.len()
    }
    pub fn is_empty(&self) -> bool {
        self.messages.is_empty()
    }
    pub fn clear(&mut self) {
        self.messages.clear();
        self.levels.clear();
    }
}
