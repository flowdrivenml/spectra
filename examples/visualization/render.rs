//! The custom wgpu layer: one pipeline, one storage buffer for the field and one
//! uniform for everything that changes from frame to frame.

use eframe::egui_wgpu::{self, CallbackResources, CallbackTrait, ScreenDescriptor, wgpu};

use crate::field::{Cell, Field};

#[repr(C)]
#[derive(Clone, Copy)]
pub struct Uniforms {
    pub view: [f32; 4],
    pub grid: [u32; 4],
    pub scale: [f32; 4],
    pub selected: [i32; 4],
}

impl Uniforms {
    fn bytes(&self) -> Vec<u8> {
        let words = (self.view.map(f32::to_bits).into_iter())
            .chain(self.grid)
            .chain(self.scale.map(f32::to_bits))
            .chain(self.selected.map(|v| v as u32));
        words.flat_map(u32::to_le_bytes).collect()
    }
}

fn cell_bytes(cells: &[Cell]) -> Vec<u8> {
    cells
        .iter()
        .flat_map(|c| {
            [
                c.displayed.to_bits(),
                c.memory.to_bits(),
                c.turnover.to_bits(),
                c.bid_share.to_bits(),
                c.flags,
            ]
        })
        .flat_map(u32::to_le_bytes)
        .collect()
}

pub struct FieldPipeline {
    pipeline: wgpu::RenderPipeline,
    uniforms: wgpu::Buffer,
    cells: wgpu::Buffer,
    bind: wgpu::BindGroup,
    /// Version of the field currently in the buffer.
    uploaded: u64,
}

impl FieldPipeline {
    /// `capacity` is the largest number of cells any later field may have.
    pub fn new(device: &wgpu::Device, format: wgpu::TextureFormat, capacity: usize) -> Self {
        let module = device.create_shader_module(wgpu::include_wgsl!("field.wgsl"));
        let buffer = |label, size: u64, usage| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some(label),
                size,
                usage: usage | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            })
        };
        let uniforms = buffer("uniforms", 64, wgpu::BufferUsages::UNIFORM);
        let cells = buffer("cells", capacity as u64 * 20, wgpu::BufferUsages::STORAGE);
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("field"),
            layout: None,
            vertex: wgpu::VertexState {
                module: &module,
                entry_point: Some("vertex"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            primitive: Default::default(),
            depth_stencil: None,
            multisample: Default::default(),
            fragment: Some(wgpu::FragmentState {
                module: &module,
                entry_point: Some("fragment"),
                targets: &[Some(format.into())],
                compilation_options: Default::default(),
            }),
            multiview_mask: None,
            cache: None,
        });
        let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("field"),
            layout: &pipeline.get_bind_group_layout(0),
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: uniforms.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: cells.as_entire_binding(),
                },
            ],
        });
        FieldPipeline {
            pipeline,
            uniforms,
            cells,
            bind,
            uploaded: 0,
        }
    }
}

/// One frame's draw request, handed to egui as a paint callback.
pub struct FieldCallback {
    pub uniforms: Uniforms,
    pub field: std::sync::Arc<Field>,
    pub version: u64,
}

impl CallbackTrait for FieldCallback {
    fn prepare(
        &self,
        _device: &wgpu::Device,
        queue: &wgpu::Queue,
        _screen: &ScreenDescriptor,
        _encoder: &mut wgpu::CommandEncoder,
        resources: &mut CallbackResources,
    ) -> Vec<wgpu::CommandBuffer> {
        if let Some(p) = resources.get_mut::<FieldPipeline>() {
            if p.uploaded != self.version {
                queue.write_buffer(&p.cells, 0, &cell_bytes(&self.field.cells));
                p.uploaded = self.version;
            }
            queue.write_buffer(&p.uniforms, 0, &self.uniforms.bytes());
        }
        Vec::new()
    }

    fn paint(
        &self,
        _info: eframe::egui::PaintCallbackInfo,
        pass: &mut wgpu::RenderPass<'static>,
        resources: &egui_wgpu::CallbackResources,
    ) {
        if let Some(p) = resources.get::<FieldPipeline>() {
            pass.set_pipeline(&p.pipeline);
            pass.set_bind_group(0, &p.bind, &[]);
            pass.draw(0..3, 0..1);
        }
    }
}
