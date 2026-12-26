//! Terminal ownership and restoration.
//!
//! Adapted from FinThesis `engine/src/shared/terminal/{guard,interrupt}.rs`
//! (commit e8e191b, Apache-2.0); see PROVENANCE.md. Changed: the cursor is shown
//! after leaving the alternate screen, and both pieces live in one file.

use crossterm::{
    cursor::Show,
    execute,
    terminal::{EnterAlternateScreen, LeaveAlternateScreen, disable_raw_mode, enable_raw_mode},
};
use std::{
    io,
    sync::{
        Once,
        atomic::{AtomicBool, Ordering},
    },
};

static INSTALL: Once = Once::new();
static ACTIVE: AtomicBool = AtomicBool::new(false);
static INTERRUPTED: AtomicBool = AtomicBool::new(false);

fn restore() {
    if ACTIVE.swap(false, Ordering::SeqCst) {
        let _ = execute!(io::stdout(), LeaveAlternateScreen, Show);
        let _ = disable_raw_mode();
    }
}

extern "C" fn request_interrupt(_: libc::c_int) {
    INTERRUPTED.store(true, Ordering::Relaxed);
}

/// Set by SIGINT, SIGTERM or SIGHUP; the event loop then returns normally.
pub fn interrupted() -> bool {
    INTERRUPTED.load(Ordering::Relaxed)
}

/// Restores the terminal on normal exits, errors, and unwinding, before panic
/// diagnostics are printed.
pub struct TerminalGuard;

impl TerminalGuard {
    pub fn enter() -> io::Result<Self> {
        INSTALL.call_once(|| {
            let previous = std::panic::take_hook();
            std::panic::set_hook(Box::new(move |info| {
                restore();
                previous(info);
            }));
            for signal in [libc::SIGINT, libc::SIGTERM, libc::SIGHUP] {
                // SAFETY: the handler performs only a lock-free atomic store.
                unsafe {
                    libc::signal(signal, request_interrupt as *const () as libc::sighandler_t)
                };
            }
        });
        if ACTIVE.swap(true, Ordering::SeqCst) {
            return Err(io::Error::other("the terminal is already owned"));
        }
        if let Err(error) =
            enable_raw_mode().and_then(|()| execute!(io::stdout(), EnterAlternateScreen))
        {
            restore();
            return Err(error);
        }
        Ok(Self)
    }
}

impl Drop for TerminalGuard {
    fn drop(&mut self) {
        restore();
    }
}
