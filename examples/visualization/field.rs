//! Historical spatial state: a price-by-time field computed once from book
//! samples, plus the replay cursor and the view transform. No graphics here.
//!
//! Proposed definitions, per price row and sample k (see the documentation page
//! `visualization/engine/prototype`):
//!
//!   a = 2^(-1 / half_life)
//!   memory_k   = a * memory_{k-1}   + (1 - a) * displayed_k
//!   turnover_k = a * turnover_{k-1} + (1 - a) * |displayed_k - displayed_{k-1}|
//!
//! Both are held, not decayed toward zero, while the row is unobserved, because
//! an unobserved level is not an empty one.

/// One side of the book at one sample. `None` in a row means not published.
#[derive(Clone, Debug, PartialEq)]
pub struct Sample {
    /// Best bid row is `mid - 1`, best ask row is `mid`.
    pub mid: usize,
    pub size: Vec<Option<f32>>,
}

/// `None` is a feed gap: nothing was observed for any row.
pub type Stream = Vec<Option<Sample>>;

pub const GAP: u32 = 1;
pub const OUTSIDE: u32 = 2;
pub const ASK: u32 = 4;
pub const MID: u32 = 8;

/// GPU layout: five 32-bit words, matching `struct Cell` in `field.wgsl`.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Cell {
    pub displayed: f32,
    pub memory: f32,
    pub turnover: f32,
    /// Share of the memory that was formed while the row was on the bid side.
    pub bid_share: f32,
    pub flags: u32,
}

/// Everything a row needs to continue: the checkpoint of this computation.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct RowState {
    memory: f32,
    bid_memory: f32,
    turnover: f32,
    last: Option<f32>,
    /// Consecutive observed samples with displayed quantity above zero.
    pub age: u32,
}

impl RowState {
    pub fn step(&mut self, observed: Option<(f32, bool)>, alpha: f32) {
        let Some((displayed, bid)) = observed else {
            // Change across an unobserved stretch is unknown, and so is age.
            self.last = None;
            self.age = 0;
            return;
        };
        let change = self.last.map_or(0.0, |last| (displayed - last).abs());
        let bid_part = if bid { displayed } else { 0.0 };
        self.memory = alpha * self.memory + (1.0 - alpha) * displayed;
        self.bid_memory = alpha * self.bid_memory + (1.0 - alpha) * bid_part;
        self.turnover = alpha * self.turnover + (1.0 - alpha) * change;
        self.last = Some(displayed);
        self.age = if displayed > 0.0 { self.age + 1 } else { 0 };
    }
}

pub struct Field {
    pub columns: usize,
    pub rows: usize,
    /// Column-major: `cells[column * rows + row]`.
    pub cells: Vec<Cell>,
    pub ages: Vec<u32>,
}

impl Field {
    /// `ticks` price rows of the stream are summed into one field row. A group
    /// with any unpublished member is unobserved: a partial sum would read as
    /// less liquidity than there was.
    pub fn compute(stream: &Stream, ticks: usize, half_life: f32) -> Field {
        let source_rows = stream.iter().flatten().next().map_or(0, |s| s.size.len());
        let ticks = ticks.max(1);
        let rows = source_rows / ticks;
        let alpha = (-1.0 / half_life.max(1e-3)).exp2();
        let mut states = vec![RowState::default(); rows];
        let mut cells = Vec::with_capacity(stream.len() * rows);
        let mut ages = Vec::with_capacity(stream.len() * rows);
        for sample in stream {
            for (row, state) in states.iter_mut().enumerate() {
                let mut flags = 0;
                let observed = match sample {
                    None => {
                        flags |= GAP;
                        None
                    }
                    Some(s) => {
                        let group = row * ticks..(row + 1) * ticks;
                        let bid = group.start + ticks / 2 < s.mid;
                        if !bid {
                            flags |= ASK;
                        }
                        if group.contains(&s.mid) {
                            flags |= MID;
                        }
                        let total: Option<f32> = s.size[group].iter().copied().sum();
                        if total.is_none() {
                            flags |= OUTSIDE;
                        }
                        total.map(|d| (d, bid))
                    }
                };
                state.step(observed, alpha);
                cells.push(Cell {
                    displayed: observed.map_or(0.0, |o| o.0),
                    memory: state.memory,
                    turnover: state.turnover,
                    bid_share: if state.memory > 0.0 {
                        state.bid_memory / state.memory
                    } else {
                        0.0
                    },
                    flags,
                });
                ages.push(state.age);
            }
        }
        Field {
            columns: stream.len(),
            rows,
            cells,
            ages,
        }
    }

    pub fn cell(&self, column: usize, row: usize) -> Option<(&Cell, u32)> {
        if column >= self.columns || row >= self.rows {
            return None;
        }
        let i = column * self.rows + row;
        Some((&self.cells[i], self.ages[i]))
    }
}

/// The visible rectangle in data units: columns rightwards, rows upwards.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct View {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

impl View {
    pub fn all(field: &Field) -> View {
        View {
            x: 0.0,
            y: 0.0,
            width: field.columns as f32,
            height: field.rows as f32,
        }
    }

    /// `u` runs 0..1 left to right, `v` 0..1 top to bottom.
    pub fn data(&self, u: f32, v: f32) -> (f32, f32) {
        (self.x + u * self.width, self.y + (1.0 - v) * self.height)
    }

    /// Zoom by `factor` keeping the data point under (`u`, `v`) in place.
    pub fn zoom(&mut self, u: f32, v: f32, factor: f32) {
        let (px, py) = self.data(u, v);
        self.width = (self.width * factor).clamp(8.0, 4096.0);
        self.height = (self.height * factor).clamp(8.0, 1024.0);
        self.x = px - u * self.width;
        self.y = py - (1.0 - v) * self.height;
    }

    /// Drag by a fraction of the viewport.
    pub fn pan(&mut self, du: f32, dv: f32) {
        self.x -= du * self.width;
        self.y += dv * self.height;
    }
}

/// Playback position. Speed changes how often `advance` moves the cursor,
/// never the field.
#[derive(Clone, Copy, Debug)]
pub struct Replay {
    position: f64,
    pub columns: usize,
    pub playing: bool,
    /// Samples per wall-clock second.
    pub speed: f32,
}

impl Replay {
    pub fn at(column: usize, columns: usize) -> Replay {
        let mut replay = Replay {
            position: 0.0,
            columns,
            playing: false,
            speed: 30.0,
        };
        replay.seek(column);
        replay
    }

    pub fn cursor(&self) -> usize {
        self.position as usize
    }

    pub fn seek(&mut self, column: usize) {
        self.position = column.min(self.columns.saturating_sub(1)) as f64;
    }

    pub fn step(&mut self, by: isize) {
        self.seek(self.cursor().saturating_add_signed(by));
    }

    pub fn advance(&mut self, seconds: f32) {
        if !self.playing {
            return;
        }
        let end = self.columns.saturating_sub(1) as f64;
        self.position = (self.position + f64::from(seconds * self.speed)).min(end);
        self.playing = self.position < end;
    }
}
