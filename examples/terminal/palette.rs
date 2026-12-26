//! Spectra colours (the documentation site's dark theme) and fallbacks.
//!
//! The idea of one palette module shared by every screen comes from FinThesis
//! `engine/src/shared/terminal/palette.rs`; the colours are Spectra's own.

use ratatui::{buffer::Buffer, style::Color};

pub const BG: Color = Color::Rgb(16, 10, 12);
pub const SURFACE: Color = Color::Rgb(39, 21, 27);
pub const SELECTED: Color = Color::Rgb(69, 15, 33);
pub const LINE: Color = Color::Rgb(141, 100, 111);
pub const FG: Color = Color::Rgb(227, 216, 211);
pub const IVORY: Color = Color::Rgb(246, 236, 224);
pub const MUTED: Color = Color::Rgb(185, 166, 170);
pub const GOLD: Color = Color::Rgb(217, 179, 111);
pub const CYAN: Color = Color::Rgb(114, 195, 187);
pub const GREEN: Color = Color::Rgb(124, 198, 156);
pub const CORAL: Color = Color::Rgb(233, 142, 147);
pub const VIOLET: Color = Color::Rgb(187, 158, 222);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Depth {
    True,
    Indexed,
    Mono,
}

impl Depth {
    /// `NO_COLOR` wins, then `COLORTERM`; otherwise assume 256 colours.
    pub fn detect() -> Self {
        if std::env::var_os("NO_COLOR").is_some_and(|v| !v.is_empty()) {
            return Self::Mono;
        }
        match std::env::var("COLORTERM").as_deref() {
            Ok("truecolor" | "24bit") => Self::True,
            _ => Self::Indexed,
        }
    }

    /// Rewrites a finished frame, so screens are written once in true colour.
    pub fn apply(self, buffer: &mut Buffer) {
        if self == Self::True {
            return;
        }
        for cell in &mut buffer.content {
            // Without colour the selection still needs to be visible.
            if self == Self::Mono && cell.bg == SELECTED {
                cell.modifier |= ratatui::style::Modifier::REVERSED;
            }
            cell.fg = self.map(cell.fg);
            cell.bg = self.map(cell.bg);
        }
    }

    fn map(self, color: Color) -> Color {
        match (self, color) {
            (Self::Mono, _) => Color::Reset,
            (Self::Indexed, Color::Rgb(r, g, b)) => {
                // The xterm 6x6x6 cube; dark warm surfaces would collapse to
                // black there, so they are pinned to nearby entries.
                match color {
                    BG => Color::Indexed(233),
                    SURFACE => Color::Indexed(235),
                    SELECTED => Color::Indexed(52),
                    _ => {
                        let step = |v: u8| (u16::from(v) * 5 + 127) / 255;
                        Color::Indexed((16 + 36 * step(r) + 6 * step(g) + step(b)) as u8)
                    }
                }
            }
            _ => color,
        }
    }
}
