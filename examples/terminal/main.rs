//! Spectra Terminal, a proposed interface demonstrated on simulated data.
//!
//! `cargo run --example terminal`
//!
//! It opens no file, no socket and no engine. The same screens are exported by
//! the tests for the preview on the documentation site.

mod guard;
mod palette;
mod state;
#[cfg(test)]
mod tests;
mod view;

use crossterm::event::{self, Event, KeyCode, KeyEvent, KeyEventKind, KeyModifiers};
use ratatui::{Terminal, backend::CrosstermBackend};
use std::{
    io::{self, IsTerminal},
    time::{Duration, Instant},
};

const TICK: Duration = Duration::from_millis(700);

fn translate(key: KeyEvent) -> Option<state::Key> {
    use state::Key;
    Some(match key.code {
        KeyCode::Char(c) if key.modifiers.contains(KeyModifiers::CONTROL) => Key::Ctrl(c),
        KeyCode::Char(c) => Key::Char(c),
        KeyCode::Enter => Key::Enter,
        KeyCode::Esc => Key::Esc,
        KeyCode::Tab => Key::Tab,
        KeyCode::BackTab => Key::BackTab,
        KeyCode::Up => Key::Up,
        KeyCode::Down => Key::Down,
        KeyCode::Left => Key::Left,
        KeyCode::Right => Key::Right,
        KeyCode::Backspace => Key::Backspace,
        _ => return None,
    })
}

fn main() -> io::Result<()> {
    if !io::stdin().is_terminal() || !io::stdout().is_terminal() {
        return Err(io::Error::other(
            "the demonstration needs an interactive terminal",
        ));
    }
    let depth = palette::Depth::detect();
    let _guard = guard::TerminalGuard::enter()?;
    let mut terminal = Terminal::new(CrosstermBackend::new(io::stdout()))?;
    let mut app = state::App::default();
    let mut ticked = Instant::now();
    while !app.quit && !guard::interrupted() {
        terminal.draw(|f| {
            view::render(f, &app);
            depth.apply(f.buffer_mut());
        })?;
        // Simulated time advances independently of how fast keys arrive.
        if event::poll(TICK.saturating_sub(ticked.elapsed()))?
            && let Event::Key(key) = event::read()?
            && key.kind == KeyEventKind::Press
            && let Some(key) = translate(key)
        {
            app.key(key);
        }
        if ticked.elapsed() >= TICK {
            app.tick();
            ticked = Instant::now();
        }
    }
    Ok(())
}
