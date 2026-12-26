//! Controls, navigation and numeric inspection. The application holds view
//! state only; every quantity comes from `field`.

use std::sync::Arc;

use eframe::egui;
use eframe::egui_wgpu;

use crate::data;
use crate::field::{self, Field, Replay, Stream, View};
use crate::render::{FieldCallback, Uniforms};

const LAYERS: [(u32, &str); 5] = [
    (1, "Displayed quantity (brightness)"),
    (2, "Historical memory (wine to gold)"),
    (4, "Turnover (hatch density)"),
    (8, "Side composition (blue bid, orange ask)"),
    (16, "Best ask row (ivory dashes)"),
];

pub struct App {
    stream: Stream,
    field: Arc<Field>,
    version: u64,
    ticks: usize,
    half_life: f32,
    saturation: f32,
    layers: u32,
    view: View,
    pub replay: Replay,
    selected: Option<(usize, usize)>,
    /// Close the window after this many frames (smoke test).
    pub frames_left: Option<u32>,
}

impl App {
    pub fn new() -> App {
        let stream = data::stream();
        let field = Arc::new(Field::compute(&stream, 1, 64.0));
        App {
            view: View::all(&field),
            replay: Replay::at(field.columns - 1, field.columns),
            selected: Some((field.columns - 1, data::PERSISTENT)),
            stream,
            field,
            version: 1,
            ticks: 1,
            half_life: 64.0,
            saturation: 48.0,
            layers: 31,
            frames_left: None,
        }
    }

    /// Largest field any setting can produce, in cells.
    pub fn capacity(&self) -> usize {
        data::COLUMNS * data::ROWS
    }

    fn recompute(&mut self) {
        self.field = Arc::new(Field::compute(&self.stream, self.ticks, self.half_life));
        self.version += 1;
    }

    fn controls(&mut self, ui: &mut egui::Ui) {
        ui.heading("Historical liquidity field");
        ui.label("Prototype on generated data. Not market data.");
        ui.separator();
        ui.horizontal(|ui| {
            let label = if self.replay.playing { "Pause" } else { "Play" };
            if ui.button(label).clicked() {
                self.toggle();
            }
            if ui.button("Step back").clicked() {
                self.replay.step(-1);
            }
            if ui.button("Step").clicked() {
                self.replay.step(1);
            }
        });
        let mut cursor = self.replay.cursor();
        let last = self.replay.columns - 1;
        if ui
            .add(egui::Slider::new(&mut cursor, 0..=last).text("sample"))
            .changed()
        {
            self.replay.seek(cursor);
        }
        ui.add(
            egui::Slider::new(&mut self.replay.speed, 1.0..=600.0)
                .logarithmic(true)
                .text("samples/s"),
        );
        ui.separator();
        let mut changed = ui
            .add(
                egui::Slider::new(&mut self.half_life, 2.0..=512.0)
                    .logarithmic(true)
                    .text("half-life, samples"),
            )
            .changed();
        ui.horizontal(|ui| {
            ui.label("Price resolution, ticks");
            for ticks in [1, 2, 4] {
                changed |= ui
                    .selectable_value(&mut self.ticks, ticks, ticks.to_string())
                    .changed();
            }
        });
        if changed {
            self.selected = None;
            let full = View::all(&self.field);
            self.recompute();
            let scale = self.field.rows as f32 / full.height;
            self.view.y *= scale;
            self.view.height *= scale;
        }
        ui.add(egui::Slider::new(&mut self.saturation, 4.0..=200.0).text("full-scale quantity"));
        for (bit, label) in LAYERS {
            let mut on = self.layers & bit != 0;
            if ui.checkbox(&mut on, label).changed() {
                self.layers ^= bit;
            }
        }
        ui.label("Crossed stripes: feed gap. Dots: beyond the published depth.");
        if ui.button("Reset view").clicked() {
            self.view = View::all(&self.field);
        }
        ui.separator();
        self.inspect(ui);
    }

    fn inspect(&self, ui: &mut egui::Ui) {
        let Some((column, row)) = self.selected else {
            ui.label("Click a cell to inspect it.");
            return;
        };
        if column > self.replay.cursor() {
            ui.label("Selected cell is after the replay cursor.");
            return;
        }
        let Some((cell, age)) = self.field.cell(column, row) else {
            return;
        };
        ui.label(format!(
            "sample {column}, price rows {}..{}",
            row * self.ticks,
            (row + 1) * self.ticks
        ));
        let unobserved = cell.flags & (field::GAP | field::OUTSIDE) != 0;
        ui.monospace(if cell.flags & field::GAP != 0 {
            "displayed   unobserved (feed gap)".to_owned()
        } else if cell.flags & field::OUTSIDE != 0 {
            "displayed   unobserved (beyond depth)".to_owned()
        } else {
            format!("displayed   {:.1}", cell.displayed)
        });
        ui.monospace(format!(
            "memory      {:.2}{}",
            cell.memory,
            if unobserved { " (held)" } else { "" }
        ));
        ui.monospace(format!("turnover    {:.2}", cell.turnover));
        ui.monospace(format!("bid share   {:.2}", cell.bid_share));
        ui.monospace(if unobserved {
            "age         unknown".to_owned()
        } else {
            format!("age         at least {age} samples")
        });
    }

    fn toggle(&mut self) {
        if !self.replay.playing && self.replay.cursor() + 1 == self.replay.columns {
            self.replay.seek(0);
        }
        self.replay.playing = !self.replay.playing;
    }

    fn canvas(&mut self, ui: &mut egui::Ui) {
        let (rect, response) =
            ui.allocate_exact_size(ui.available_size(), egui::Sense::click_and_drag());
        let at = |p: egui::Pos2| {
            (
                (p.x - rect.left()) / rect.width(),
                (p.y - rect.top()) / rect.height(),
            )
        };
        if response.dragged() {
            let d = response.drag_delta();
            self.view
                .pan(d.x / rect.width().max(1.0), d.y / rect.height().max(1.0));
        }
        if let Some(pointer) = response.hover_pos() {
            let (scroll, pinch) = ui.input(|i| (i.smooth_scroll_delta().y, i.zoom_delta()));
            let factor = (-scroll * 0.002).exp() / pinch;
            if factor != 1.0 {
                let (u, v) = at(pointer);
                self.view.zoom(u, v, factor);
            }
        }
        if response.clicked()
            && let Some(p) = response.interact_pointer_pos()
        {
            let (u, v) = at(p);
            let (x, y) = self.view.data(u, v);
            let inside = x >= 0.0 && y >= 0.0;
            let cell = (x as usize, y as usize);
            self.selected = (inside && self.field.cell(cell.0, cell.1).is_some()).then_some(cell);
        }
        let selected = self
            .selected
            .map_or([-1, -1], |(c, r)| [c as i32, r as i32]);
        let uniforms = Uniforms {
            view: [self.view.x, self.view.y, self.view.width, self.view.height],
            grid: [
                self.field.columns as u32,
                self.field.rows as u32,
                self.replay.cursor() as u32,
                self.layers,
            ],
            // A fixed scale chosen by the reader, never one fitted to data that
            // includes samples after the cursor.
            scale: [self.saturation, self.saturation / 4.0, 0.0, 0.0],
            selected: [selected[0], selected[1], 0, 0],
        };
        ui.painter().add(egui_wgpu::Callback::new_paint_callback(
            rect,
            FieldCallback {
                uniforms,
                field: self.field.clone(),
                version: self.version,
            },
        ));
    }

    pub fn show(&mut self, ui: &mut egui::Ui) {
        let (space, left, right, dt) = ui.input(|i| {
            (
                i.key_pressed(egui::Key::Space),
                i.key_pressed(egui::Key::ArrowLeft),
                i.key_pressed(egui::Key::ArrowRight),
                i.stable_dt,
            )
        });
        if space {
            self.toggle();
        }
        if left {
            self.replay.step(-1);
        }
        if right {
            self.replay.step(1);
        }
        self.replay.advance(dt.min(0.1));
        egui::Panel::left("controls")
            .exact_size(330.0)
            .show(ui, |ui| self.controls(ui));
        egui::CentralPanel::default().show(ui, |ui| self.canvas(ui));
        if self.replay.playing {
            ui.ctx().request_repaint();
        }
    }
}

impl eframe::App for App {
    fn ui(&mut self, ui: &mut egui::Ui, _frame: &mut eframe::Frame) {
        self.show(ui);
        if let Some(left) = &mut self.frames_left {
            if *left == 0 {
                ui.ctx().send_viewport_cmd(egui::ViewportCommand::Close);
            } else {
                *left -= 1;
                ui.ctx().request_repaint();
            }
        }
    }
}
