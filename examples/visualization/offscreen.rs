//! Render one frame of the whole interface without a window, and optionally time
//! repeated frames. Used to check the shader and layout on a headless machine.

use std::path::Path;
use std::time::Instant;

use eframe::egui;
use eframe::egui_wgpu::{self, wgpu};

use crate::app::App;
use crate::render::FieldPipeline;

const SIZE: [u32; 2] = [1280, 800];
const FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8Unorm;
type Error = Box<dyn std::error::Error>;

/// Native adapter and device futures are ready when first polled.
fn ready<T>(future: impl Future<Output = T>) -> T {
    let mut context = std::task::Context::from_waker(std::task::Waker::noop());
    let mut future = std::pin::pin!(future);
    loop {
        if let std::task::Poll::Ready(value) = future.as_mut().poll(&mut context) {
            return value;
        }
        std::thread::yield_now();
    }
}

pub fn run(png: &Path, mut app: App, frames: u32) -> Result<(), Error> {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
    let adapter = ready(instance.request_adapter(&Default::default()))?;
    let (device, queue) = ready(adapter.request_device(&Default::default()))?;
    let info = adapter.get_info();
    println!("adapter: {} ({:?})", info.name, info.backend);

    let mut renderer = egui_wgpu::Renderer::new(&device, FORMAT, Default::default());
    renderer
        .callback_resources
        .insert(FieldPipeline::new(&device, FORMAT, app.capacity()));
    let ctx = egui::Context::default();
    ctx.set_visuals(egui::Visuals::dark());
    let extent = wgpu::Extent3d {
        width: SIZE[0],
        height: SIZE[1],
        depth_or_array_layers: 1,
    };
    let texture = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("target"),
        size: extent,
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: FORMAT,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    });
    let target = texture.create_view(&Default::default());
    let screen = egui_wgpu::ScreenDescriptor {
        size_in_pixels: SIZE,
        pixels_per_point: 1.0,
    };

    let mut times = Vec::new();
    // Two warm-up frames settle the layout and upload the font atlas.
    for frame in 0..frames.max(1) + 2 {
        let start = Instant::now();
        let input = egui::RawInput {
            screen_rect: Some(egui::Rect::from_min_size(
                egui::Pos2::ZERO,
                egui::vec2(SIZE[0] as f32, SIZE[1] as f32),
            )),
            ..Default::default()
        };
        let output = ctx.run_ui(input, |ui| app.show(ui));
        for (id, delta) in &output.textures_delta.set {
            for delta in delta {
                renderer.update_texture(&device, &queue, *id, delta);
            }
        }
        let jobs = ctx.tessellate(output.shapes, output.pixels_per_point);
        let mut encoder = device.create_command_encoder(&Default::default());
        let extra = renderer.update_buffers(&device, &queue, &mut encoder, &jobs, &screen);
        {
            let pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &target,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                ..Default::default()
            });
            renderer.render(&mut pass.forget_lifetime(), &jobs, &screen);
        }
        queue.submit(extra.into_iter().chain([encoder.finish()]));
        device.poll(wgpu::PollType::wait_indefinitely())?;
        if frame >= 2 {
            times.push(start.elapsed());
        }
    }
    if frames > 1 {
        times.sort();
        let at = |q: f64| times[((times.len() - 1) as f64 * q) as usize];
        println!(
            "{frames} frames at {}x{}, submit to completion: p50 {:?}, p99 {:?}, max {:?}",
            SIZE[0],
            SIZE[1],
            at(0.5),
            at(0.99),
            at(1.0)
        );
    }

    // Copy the target back; rows are padded to 256 bytes.
    let padded = (SIZE[0] * 4).next_multiple_of(256);
    let readback = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("readback"),
        size: u64::from(padded * SIZE[1]),
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut encoder = device.create_command_encoder(&Default::default());
    encoder.copy_texture_to_buffer(
        texture.as_image_copy(),
        wgpu::TexelCopyBufferInfo {
            buffer: &readback,
            layout: wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(padded),
                rows_per_image: None,
            },
        },
        extent,
    );
    queue.submit([encoder.finish()]);
    readback.map_async(wgpu::MapMode::Read, .., |result| {
        result.expect("mapping the readback buffer");
    });
    device.poll(wgpu::PollType::wait_indefinitely())?;
    let data = readback.get_mapped_range(..)?;
    let mut scanlines = Vec::new();
    for row in data.chunks(padded as usize) {
        scanlines.push(0); // PNG filter type: none
        scanlines.extend_from_slice(&row[..SIZE[0] as usize * 4]);
    }
    write_png(png, SIZE, &scanlines)?;
    println!("wrote {}", png.display());
    Ok(())
}

/// Minimal RGBA8 PNG writer over the compression crate Spectra already uses.
fn write_png(path: &Path, size: [u32; 2], scanlines: &[u8]) -> Result<(), Error> {
    use std::io::Write;
    let chunk = |out: &mut Vec<u8>, kind: &[u8; 4], body: &[u8]| {
        out.extend((body.len() as u32).to_be_bytes());
        let mut crc = flate2::Crc::new();
        crc.update(kind);
        crc.update(body);
        out.extend(kind);
        out.extend(body);
        out.extend(crc.sum().to_be_bytes());
    };
    let mut header = Vec::new();
    header.extend(size[0].to_be_bytes());
    header.extend(size[1].to_be_bytes());
    header.extend([8, 6, 0, 0, 0]);
    let mut zlib = flate2::write::ZlibEncoder::new(Vec::new(), Default::default());
    zlib.write_all(scanlines)?;
    let mut out = b"\x89PNG\r\n\x1a\n".to_vec();
    chunk(&mut out, b"IHDR", &header);
    chunk(&mut out, b"IDAT", &zlib.finish()?);
    chunk(&mut out, b"IEND", &[]);
    std::fs::write(path, out)?;
    Ok(())
}
