use std::{
    alloc::{GlobalAlloc, Layout, System},
    cell::Cell,
};

thread_local! {
    static CALLS: Cell<u64> = const { Cell::new(0) };
}

/// Allocations of the calling thread.
pub(crate) fn count() -> u64 {
    CALLS.get()
}

/// Install as `#[global_allocator]` to fill [`Stage::allocations`](crate::Stage).
/// Counting slows allocation, so compare timings only between like builds.
pub struct CountingAllocator;

// SAFETY: every operation is delegated to `System` with unchanged arguments, and
// the thread-local counter is const-initialized, so counting cannot allocate.
unsafe impl GlobalAlloc for CountingAllocator {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        CALLS.set(CALLS.get() + 1);
        unsafe { System.alloc(layout) }
    }
    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        unsafe { System.dealloc(ptr, layout) }
    }
    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        CALLS.set(CALLS.get() + 1);
        unsafe { System.realloc(ptr, layout, size) }
    }
}
