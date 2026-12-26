//! Proposed rendering prototype: a historical liquidity field drawn by a custom
//! wgpu shader inside an egui window, on generated data. It is not the
//! visualization engine.
//!
//! cargo run --release --features visualization --example visualization
//! ... -- --png field.png [--cursor N] [--bench FRAMES]
//! ... -- --frames N          (open a window, draw N frames, close)

mod app;
mod data;
mod field;
mod offscreen;
mod render;
#[cfg(test)]
mod tests;

use eframe::egui_wgpu::RenderState;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut app = app::App::new();
    let mut png = None;
    let mut bench = 1;
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        let value = args.next().ok_or_else(|| format!("{arg} needs a value"))?;
        match arg.as_str() {
            "--png" => png = Some(std::path::PathBuf::from(value)),
            "--bench" => bench = value.parse()?,
            "--cursor" => app.replay.seek(value.parse()?),
            "--frames" => app.frames_left = Some(value.parse()?),
            _ => return Err(format!("unknown argument {arg}").into()),
        }
    }
    if let Some(path) = png {
        return offscreen::run(&path, app, bench);
    }
    let options = eframe::NativeOptions {
        viewport: eframe::egui::ViewportBuilder::default().with_inner_size([1280.0, 800.0]),
        ..Default::default()
    };
    eframe::run_native(
        "Spectra visualization prototype",
        options,
        Box::new(|context| {
            let RenderState {
                device,
                renderer,
                target_format,
                adapter,
                ..
            } = context
                .wgpu_render_state
                .as_ref()
                .ok_or("the wgpu renderer is required")?;
            println!("adapter: {}", adapter.get_info().name);
            renderer
                .write()
                .callback_resources
                .insert(render::FieldPipeline::new(
                    device,
                    *target_format,
                    app.capacity(),
                ));
            context.egui_ctx.set_visuals(eframe::egui::Visuals::dark());
            Ok(Box::new(app))
        }),
    )?;
    Ok(())
}
