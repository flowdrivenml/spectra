// One full-viewport triangle; every visual channel is decided per pixel from a
// storage buffer of historical state. Panning, zooming, layer selection and the
// replay cursor change only the uniform, never the data.

struct Uniforms {
    view: vec4<f32>,      // x, y, width, height in data units
    grid: vec4<u32>,      // columns, rows, cursor column, layer bits
    scale: vec4<f32>,     // size saturation, turnover saturation, unused, unused
    selected: vec4<i32>,  // column, row, unused, unused
}

struct Cell {
    displayed: f32,
    memory: f32,
    turnover: f32,
    bid_share: f32,
    flags: u32,
}

@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var<storage, read> cells: array<Cell>;

const DISPLAYED: u32 = 1u;
const MEMORY: u32 = 2u;
const TURNOVER: u32 = 4u;
const COMPOSITION: u32 = 8u;
const MIDLINE: u32 = 16u;

const GAP: u32 = 1u;
const OUTSIDE: u32 = 2u;
const MID: u32 = 8u;

struct Out {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
}

@vertex
fn vertex(@builtin(vertex_index) i: u32) -> Out {
    let uv = vec2<f32>(f32((i << 1u) & 2u), f32(i & 2u));
    var out: Out;
    out.position = vec4<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, 0.0, 1.0);
    out.uv = uv;
    return out;
}

fn stripe(p: f32, period: f32, share: f32) -> bool {
    return fract(p / period) < share;
}

@fragment
fn fragment(in: Out) -> @location(0) vec4<f32> {
    let background = vec3<f32>(0.063, 0.039, 0.047);
    let x = u.view.x + in.uv.x * u.view.z;
    let y = u.view.y + (1.0 - in.uv.y) * u.view.w;
    if x < 0.0 || y < 0.0 || x >= f32(u.grid.x) || y >= f32(u.grid.y) {
        return vec4<f32>(background * 0.6, 1.0);
    }
    let column = u32(x);
    let row = u32(y);
    // Causal restriction: nothing after the cursor is drawn.
    if column > u.grid.z {
        return vec4<f32>(background * 0.6, 1.0);
    }
    let cell = cells[column * u.grid.y + row];
    let layers = u.grid.w;
    let px = in.position.x;
    let py = in.position.y;

    var colour = background;
    // Historical memory: wine to antique gold.
    if (layers & MEMORY) != 0u {
        let m = clamp(cell.memory / u.scale.x, 0.0, 1.0);
        colour = mix(colour, vec3<f32>(0.47, 0.12, 0.22), m);
        colour = mix(colour, vec3<f32>(0.85, 0.70, 0.43), m * m);
    }

    if (cell.flags & (GAP | OUTSIDE)) != 0u {
        // Unobserved is a pattern, not a colour and not zero.
        if (cell.flags & GAP) != 0u {
            if stripe(px + py, 9.0, 0.25) || stripe(px - py, 9.0, 0.25) {
                colour = mix(colour, vec3<f32>(0.55, 0.52, 0.53), 0.65);
            }
        } else if stripe(px, 6.0, 0.34) && stripe(py, 6.0, 0.34) {
            colour = mix(colour, vec3<f32>(0.55, 0.52, 0.53), 0.55);
        }
    } else if (layers & DISPLAYED) != 0u && cell.displayed > 0.0 {
        // Displayed quantity: brightness and coverage of the cell's height.
        let d = clamp(cell.displayed / u.scale.x, 0.0, 1.0);
        var side = vec3<f32>(0.89, 0.85, 0.83);
        if (layers & COMPOSITION) != 0u {
            // Blue for bid history, orange for ask history.
            side = mix(vec3<f32>(0.93, 0.55, 0.24), vec3<f32>(0.36, 0.68, 0.88), cell.bid_share);
        }
        colour = mix(colour, side, 0.08 + 0.87 * d);
    }

    // Turnover: diagonal hatching whose density rises with the value.
    if (layers & TURNOVER) != 0u && (cell.flags & (GAP | OUTSIDE)) == 0u {
        let t = clamp(cell.turnover / u.scale.y, 0.0, 1.0);
        if t > 0.03 && stripe(px - py, 6.0, 0.15 + 0.5 * t) {
            colour = colour * 0.35;
        }
    }

    if (layers & MIDLINE) != 0u && (cell.flags & MID) != 0u && fract(y) < 0.3 {
        colour = vec3<f32>(1.0, 0.96, 0.86);
    }

    // The replay cursor and the selected cell.
    let per_pixel = fwidth(x);
    if abs(x - f32(u.grid.z + 1u)) < per_pixel * 1.5 {
        colour = vec3<f32>(0.85, 0.70, 0.43);
    }
    if i32(row) == u.selected.y && i32(column) == u.selected.x {
        colour = vec3<f32>(1.0, 1.0, 1.0);
    }
    return vec4<f32>(colour, 1.0);
}
