//! Sizes and alignment of the common records, and their allocation behaviour.

#![cfg(feature = "decimal")]

use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;

use spectra_canonical::batch::{DepthBatch, TradeColumns};
use spectra_canonical::events::*;
use spectra_canonical::validate::{DepthValidator, Validate};
use spectra_canonical::*;

thread_local!(static ALLOCATIONS: Cell<u64> = const { Cell::new(0) });

struct Counting;

// SAFETY: every call is forwarded to the system allocator unchanged.
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        ALLOCATIONS.with(|count| count.set(count.get() + 1));
        // SAFETY: the caller's obligations are passed on.
        unsafe { System.alloc(layout) }
    }
    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        // SAFETY: as above.
        unsafe { System.dealloc(ptr, layout) }
    }
}

#[global_allocator]
static ALLOCATOR: Counting = Counting;

#[test]
fn record_sizes() {
    // A change here is a change of memory cost: update the documented table.
    let sizes = [
        size_of::<Time>(),
        size_of::<Ordered>(),
        size_of::<Recorded>(),
        size_of::<Trade<LightProfile, Time>>(),
        size_of::<Trade<CompactProfile, Time>>(),
        size_of::<Trade<CompactProfile, Keyed<Recorded>, TradeId>>(),
        size_of::<Trade<DecimalProfile, Time>>(),
        size_of::<Trade<ResearchProfile, Time>>(),
        size_of::<Level<LightProfile>>(),
        size_of::<Level<CompactProfile>>(),
        size_of::<Level<DecimalProfile>>(),
    ];
    assert_eq!(sizes, [8, 16, 48, 24, 32, 88, 48, 32, 16, 32, 40]);
    assert_eq!(align_of::<Trade<CompactProfile, Time>>(), 8);
    assert_eq!(align_of::<Trade<LightProfile, Time>>(), 8);
    // An unused extension costs nothing.
    assert_eq!(size_of::<()>(), 0);
}

#[test]
fn preallocated_storage_and_validation_do_not_allocate() {
    let level = Level::<CompactProfile>::new(BookSide::Bid, Price(1), LevelChange::Delete);
    let time = Time::default();
    let trade = Trade::<CompactProfile, Time> {
        header: time,
        price: Price(1),
        quantity: Quantity(1),
        side: Side::Buy,
        flags: TradeFlags::UNKNOWN,
        ext: (),
    };
    let levels = [level];
    let message: DepthMessage<CompactProfile, Time, &[_]> =
        DepthMessage::new(time, DepthKind::Absolute, SequenceRange::default(), &levels);
    let mut columns = TradeColumns::with_capacity(64);
    let mut batch = DepthBatch::with_capacity(64, 64);
    let mut validator = DepthValidator::with_capacity(8);

    let before = ALLOCATIONS.with(Cell::get);
    for _ in 0..2 {
        columns.clear();
        batch.clear();
        for _ in 0..64 {
            trade.validate().unwrap();
            validator.validate(&message).unwrap();
            columns.push(trade);
            batch.push(&message);
        }
    }
    assert_eq!(ALLOCATIONS.with(Cell::get), before);
    assert_eq!((columns.len(), batch.len()), (64, 64));
}

#[test]
fn encoding_does_not_allocate() {
    let value = Exact::parse("65000.5").unwrap();
    let increments = Increments::new(Exact::parse("0.5").unwrap(), Some(value)).unwrap();
    let scales = Scales::<CompactProfile>::new(&increments).unwrap();
    let before = ALLOCATIONS.with(Cell::get);
    let price = Price::<i64>::encode(value, &scales.price).unwrap();
    let float: Price<f64> = price.recode(&scales.price, &()).unwrap();
    assert_eq!(float.decode(&()).unwrap(), value);
    assert_eq!(ALLOCATIONS.with(Cell::get), before);
}
