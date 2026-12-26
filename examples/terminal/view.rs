//! Rendering. It reads [`App`] and draws; it never changes state.

use crate::palette::*;
use crate::state::*;
use ratatui::{
    Frame,
    layout::{Constraint, Layout, Rect},
    style::{Color, Modifier, Style},
    text::{Line, Span},
    widgets::{Block, Borders, Clear, Paragraph, Wrap},
};

pub const MIN_WIDTH: u16 = 80;
pub const MIN_HEIGHT: u16 = 24;

fn fg(color: Color) -> Style {
    Style::new().fg(color)
}

fn bold(color: Color) -> Style {
    fg(color).add_modifier(Modifier::BOLD)
}

fn line(text: impl Into<String>, color: Color) -> Line<'static> {
    Line::from(Span::styled(text.into(), fg(color)))
}

fn pair(name: &str, value: impl Into<String>, color: Color) -> Line<'static> {
    Line::from(vec![
        Span::styled(format!("{name:<13}"), fg(MUTED)),
        Span::styled(value.into(), fg(color)),
    ])
}

/// A titled panel; FinThesis `shared/terminal/widgets.rs` uses the same shape.
fn panel(f: &mut Frame, area: Rect, title: &str) -> Rect {
    let block = Block::new()
        .borders(Borders::ALL)
        .border_style(fg(LINE))
        .title(Span::styled(format!(" {title} "), bold(GOLD)));
    let inner = block.inner(area);
    f.render_widget(block, area);
    inner
}

fn text(f: &mut Frame, area: Rect, title: &str, lines: Vec<Line>) {
    let inner = panel(f, area, title);
    f.render_widget(Paragraph::new(lines).wrap(Wrap { trim: false }), inner);
}

/// A list that keeps the selected row visible.
fn list(f: &mut Frame, area: Rect, title: &str, rows: Vec<Line>, selected: usize) {
    let inner = panel(f, area, title);
    let height = inner.height as usize;
    let first = selected.saturating_sub(height.saturating_sub(1));
    for (y, (i, row)) in rows
        .into_iter()
        .enumerate()
        .skip(first)
        .take(height)
        .enumerate()
    {
        let at = Rect::new(inner.x, inner.y + y as u16, inner.width, 1);
        let mut spans = vec![Span::styled(
            if i == selected { "▸ " } else { "  " },
            bold(GOLD),
        )];
        spans.extend(row.spans);
        let style = if i == selected {
            Style::new().bg(SELECTED).fg(IVORY)
        } else {
            Style::new()
        };
        f.render_widget(Paragraph::new(Line::from(spans)).style(style), at);
    }
}

fn check(on: bool) -> &'static str {
    if on { "[x] " } else { "[ ] " }
}

fn bar(share: f64, width: usize) -> String {
    let eighths = (share.clamp(0.0, 1.0) * (width * 8) as f64).round() as usize;
    let mut out = "█".repeat(eighths / 8);
    if !eighths.is_multiple_of(8) {
        out.push([' ', '▏', '▎', '▍', '▌', '▋', '▊', '▉'][eighths % 8]);
    }
    let used = out.chars().count();
    out + &"·".repeat(width - used)
}

fn state_color(state: Exec) -> Color {
    match state {
        Exec::Completed | Exec::Prepared => GREEN,
        Exec::Invalid | Exec::Failed | Exec::Cancelled | Exec::Cancelling => CORAL,
        Exec::Draft => MUTED,
        _ => CYAN,
    }
}

/// FNV-1a: a short stable label for the frozen configuration in the mock.
pub fn fingerprint(text: &str) -> String {
    let hash = text.bytes().fold(0xcbf2_9ce4_8422_2325_u64, |h, b| {
        (h ^ u64::from(b)).wrapping_mul(0x100_0000_01b3)
    });
    format!("{:08x}", hash >> 32)
}

pub fn render(f: &mut Frame, app: &App) {
    let area = f.area();
    f.render_widget(Block::new().style(Style::new().bg(BG).fg(FG)), area);
    if area.width < MIN_WIDTH || area.height < MIN_HEIGHT {
        let message = format!(
            "Spectra Terminal needs {MIN_WIDTH}x{MIN_HEIGHT}; this window is {}x{}.\nq quits.",
            area.width, area.height
        );
        f.render_widget(Paragraph::new(message).wrap(Wrap { trim: true }), area);
        return;
    }
    let [top, middle, message, keys] = Layout::vertical([
        Constraint::Length(2),
        Constraint::Min(0),
        Constraint::Length(1),
        Constraint::Length(1),
    ])
    .areas(area);
    header(f, top, app);
    let body = if area.width >= 96 {
        let [nav, body] =
            Layout::horizontal([Constraint::Length(18), Constraint::Min(0)]).areas(middle);
        side_nav(f, nav, app);
        body
    } else {
        let [nav, body] =
            Layout::vertical([Constraint::Length(1), Constraint::Min(0)]).areas(middle);
        top_nav(f, nav, app);
        body
    };
    match app.screen {
        Screen::Dashboard => dashboard(f, body, app),
        Screen::Projects => projects(f, body, app),
        Screen::Inputs => inputs(f, body, app),
        Screen::Components => components(f, body, app),
        Screen::Pipeline => pipeline(f, body, app),
        Screen::Features => features(f, body, app),
        Screen::Execution => execution(f, body, app),
        Screen::Benchmarks => benchmarks(f, body, app),
        Screen::Optimization => optimization(f, body, app),
        Screen::Results => results(f, body, app),
        Screen::Diagnostics => diagnostics(f, body, app),
        Screen::Config => config(f, body, app),
    }
    f.render_widget(
        Paragraph::new(line(format!(" {}", app.message), IVORY)).style(Style::new().bg(SURFACE)),
        message,
    );
    f.render_widget(Paragraph::new(line(footer(app), MUTED)), keys);
    overlay(f, body, app);
}

fn header(f: &mut Frame, area: Rect, app: &App) {
    let project = if app.project_open {
        "btc_microstructure"
    } else {
        "no project"
    };
    let file = if !app.config_open {
        "no file"
    } else if app.dirty() {
        "spectra.toml *unsaved"
    } else {
        "spectra.toml"
    };
    let lines = vec![
        Line::from(vec![
            Span::styled(" ◢◣ SPECTRA TERMINAL", bold(GOLD)),
            Span::styled(format!("  {project} · {file}  "), fg(IVORY)),
            Span::styled(
                format!(" {} ", app.exec.label()),
                bold(state_color(app.exec)).add_modifier(Modifier::REVERSED),
            ),
        ]),
        Line::from(vec![
            Span::styled("◢██◣", fg(Color::Rgb(157, 24, 38))),
            Span::styled(
                " Proposed interface · simulated data · no engine",
                fg(MUTED),
            ),
        ]),
    ];
    f.render_widget(Paragraph::new(lines), area);
}

fn side_nav(f: &mut Frame, area: Rect, app: &App) {
    let rows = SCREENS
        .iter()
        .map(|&(screen, key, name)| {
            let color = if screen == app.screen { GOLD } else { FG };
            Line::from(vec![
                Span::styled(format!("{key} "), fg(MUTED)),
                Span::styled(name, fg(color)),
            ])
        })
        .collect();
    list(f, area, "Views", rows, app.index());
}

fn top_nav(f: &mut Frame, area: Rect, app: &App) {
    let at = app.index();
    let (_, key, name) = SCREENS[at];
    let next = SCREENS[(at + 1) % SCREENS.len()].2;
    let previous = SCREENS[(at + SCREENS.len() - 1) % SCREENS.len()].2;
    f.render_widget(
        Paragraph::new(Line::from(vec![
            Span::styled(format!(" ‹ {previous}  "), fg(MUTED)),
            Span::styled(
                format!(" {key} {name} "),
                Style::new().bg(SELECTED).fg(GOLD),
            ),
            Span::styled(format!("  {next} ›   keys 1-9 0 - = · Tab"), fg(MUTED)),
        ])),
        area,
    );
}

fn footer(app: &App) -> &'static str {
    match app.overlay {
        Overlay::ConfirmCancel => return " y confirm cancel   n / Esc keep running",
        Overlay::Detached => return " Enter attach   q quit",
        Overlay::Help | Overlay::Palette => return " Esc close",
        Overlay::None => {}
    }
    if app.search.is_some() {
        return " type to filter   Enter keep selection   Esc clear";
    }
    match app.screen {
        Screen::Config => " j/k select  e,l/h change  t TOML  / search  u undo  v validate  ? help",
        Screen::Features => " j/k select  Space toggle  c clock  d details  v validate  ? help",
        Screen::Pipeline => " j/k select  Space enable/disable  d graph  v validate  p prepare",
        Screen::Execution => {
            " Space pause/resume  j/k worker  d inspect  x cancel  r run  q detach"
        }
        Screen::Inputs => " j/k select  Space toggle input  v validate  ? help",
        Screen::Components => " j/k select  Enter use implementation  d details  ? help",
        Screen::Optimization => " j/k trial  Space pause/resume study  ? help",
        _ => " j/k move  Enter open  v validate  p prepare  r run  : palette  ? help  q quit",
    }
}

fn dashboard(f: &mut Frame, area: Rect, app: &App) {
    let [left, right] =
        Layout::horizontal([Constraint::Length(28), Constraint::Min(0)]).areas(area);
    let rows = DASHBOARD_ACTIONS.map(|a| line(a, IVORY)).to_vec();
    list(f, left, "Actions", rows, app.row());
    let [status, recent] =
        Layout::vertical([Constraint::Min(10), Constraint::Length(6)]).areas(right);
    let c = &app.config;
    let chosen: Vec<_> = ["trades", "depth", "liquidations"]
        .iter()
        .zip(app.inputs)
        .filter_map(|(n, on)| on.then_some(*n))
        .collect();
    let count = c.features.iter().filter(|on| **on).count();
    text(
        f,
        status,
        "Workspace",
        vec![
            pair(
                "Project",
                if app.project_open {
                    "btc_microstructure (sample)"
                } else {
                    "none open"
                },
                IVORY,
            ),
            pair("Pipeline", "historical", IVORY),
            pair("Instrument", "BTCUSDT (sample specification)", IVORY),
            pair("Inputs", chosen.join(", "), IVORY),
            pair(
                "Stages",
                format!(
                    "{} of {} enabled",
                    app.stages.iter().filter(|s| **s).count(),
                    STAGES.len()
                ),
                IVORY,
            ),
            pair(
                "Numerics",
                format!("{} / {}", PRICE[c.price], QUANTITY[c.quantity]),
                IVORY,
            ),
            pair("Order book", BOOK[c.book], IVORY),
            pair("Features", format!("{count} selected"), IVORY),
            pair(
                "Resources",
                format!("{} workers · {} GiB", c.workers, c.memory_gib),
                IVORY,
            ),
            pair("Status", app.exec.label(), state_color(app.exec)),
        ],
    );
    text(
        f,
        recent,
        "Recent runs (invented)",
        vec![
            line("#3  trade-only bars      completed", FG),
            line("#2  depth replay         failed: sequence gap", CORAL),
            line("#1  trade-only bars      cancelled", MUTED),
        ],
    );
}

fn projects(f: &mut Frame, area: Rect, app: &App) {
    let [files, about] = Layout::vertical([Constraint::Length(6), Constraint::Min(0)]).areas(area);
    let rows = vec![
        line("spectra.toml                      pipeline", IVORY),
        line("config/features/order-flow.toml   features", MUTED),
        line("config/books/dense.toml           order book", MUTED),
    ];
    list(f, files, "btc_microstructure: files", rows, app.row());
    text(
        f,
        about,
        "Project",
        vec![
            pair("Root", "btc_microstructure/", IVORY),
            pair(
                "Open",
                if app.config_open {
                    "spectra.toml"
                } else {
                    "nothing"
                },
                IVORY,
            ),
            pair("Schema", "schema_version = 1 (proposed)", IVORY),
            Line::default(),
            line(
                "Enter opens spectra.toml. Files are held in memory; the demonstration reads and writes nothing.",
                MUTED,
            ),
        ],
    );
}

const INPUTS: [(&str, &str, &str, &str); 3] = [
    (
        "data/trades.parquet",
        "event_ns, price, quantity, side, trade_id",
        "quantity in base units",
        "complete",
    ),
    (
        "data/depth.parquet",
        "event_ns, side, price, quantity, sequence",
        "absolute L2 updates with snapshots",
        "sequence checked at run time",
    ),
    (
        "data/liquidations.parquet",
        "event_ns, price, quantity, side",
        "quantity in base units",
        "may be sparse",
    ),
];

fn inputs(f: &mut Frame, area: Rect, app: &App) {
    let [sets, detail] = Layout::vertical([Constraint::Length(5), Constraint::Min(0)]).areas(area);
    let rows = INPUTS
        .iter()
        .zip(app.inputs)
        .map(|(d, on)| {
            line(
                format!("{}{}", check(on), d.0),
                if on { IVORY } else { MUTED },
            )
        })
        .collect();
    list(f, sets, "Input datasets (sample)", rows, app.row());
    let d = INPUTS[app.row()];
    text(
        f,
        detail,
        "Inspection",
        vec![
            pair("File", d.0, IVORY),
            pair("Columns", d.1, IVORY),
            pair("Meaning", d.2, IVORY),
            pair("Continuity", d.3, IVORY),
            pair(
                "Instrument",
                "BTCUSDT · tick 0.10 · lot 0.001 (sample)",
                IVORY,
            ),
            Line::default(),
            line(
                "Event counts appear only after preparation reads the file.",
                MUTED,
            ),
        ],
    );
}

fn components(f: &mut Frame, area: Rect, app: &App) {
    let [names, detail] =
        Layout::horizontal([Constraint::Length(31), Constraint::Min(0)]).areas(area);
    let c = &app.config;
    let in_use = [
        c.book,
        2 + c.price,
        if app.scheduler_sequential { 5 } else { 6 },
    ];
    let rows = COMPONENTS
        .iter()
        .enumerate()
        .map(|(i, (kind, name))| {
            let mark = if in_use.contains(&i) { "●" } else { "○" };
            let bad = i == 1 && c.price != 2;
            Line::from(vec![
                Span::styled(format!("{mark} "), fg(GOLD)),
                Span::styled(format!("{kind:<11}"), fg(MUTED)),
                Span::styled(*name, fg(if bad { CORAL } else { IVORY })),
            ])
        })
        .collect();
    list(f, names, "Registry (proposed)", rows, app.row());
    let row = app.row();
    let (about, inputs, outputs, cost) = match row {
        0 => (
            "Sparse book in a balanced tree.",
            "depth updates, any exact price",
            "best, top-n, ordered traversal",
            "update O(log n), best O(log n)",
        ),
        1 => (
            "Contiguous array indexed by tick.",
            "depth updates, integer_ticks",
            "best, top-n, ordered, price range",
            "update O(1); memory = capacity",
        ),
        2..=4 => (
            "Numerical decoder for price fields.",
            "source price text",
            "exact price in the chosen form",
            "one decode per field",
        ),
        5 => (
            "One worker, in order.",
            "execution plan",
            "results in plan order",
            "no coordination cost",
        ),
        _ => (
            "Ready queue ordered by estimated cost.",
            "execution plan, cost estimates",
            "same results, merged in order",
            "coordination per batch",
        ),
    };
    let compatibility = if row == 1 && c.price != 2 {
        line(
            format!(
                "Incompatible now: needs price = integer_ticks, not {}.",
                PRICE[c.price]
            ),
            CORAL,
        )
    } else {
        line("Compatible with the current choices.", GREEN)
    };
    let mut lines = vec![
        line(about, IVORY),
        Line::default(),
        pair("Version", "0 (not implemented)", IVORY),
        pair("Requires", inputs, IVORY),
        pair("Provides", outputs, IVORY),
        pair("Cost", cost, IVORY),
        pair(
            "Parameters",
            if row == 1 { "capacity" } else { "none" },
            IVORY,
        ),
        pair("Hardware", "any 64-bit CPU", IVORY),
        pair("Validation", "proposed, unverified", MUTED),
        pair("Benchmarks", "none measured", MUTED),
        Line::default(),
        compatibility,
    ];
    if app.detail {
        lines.push(line(
            "Switching keeps every unrelated parameter as it was.",
            CYAN,
        ));
    }
    text(f, detail, COMPONENTS[row].1, lines);
}

fn pipeline(f: &mut Frame, area: Rect, app: &App) {
    let [stages, graph] =
        Layout::horizontal([Constraint::Length(33), Constraint::Min(0)]).areas(area);
    let c = &app.config;
    let rows = STAGES
        .iter()
        .enumerate()
        .map(|(i, &(name, optional))| {
            let choice = match i {
                5 => BOOK[c.book],
                6 => SAMPLING[c.sampling],
                8 => "parquet",
                _ if optional => "",
                _ => "required",
            };
            let color = if app.stages[i] { IVORY } else { MUTED };
            Line::from(vec![
                Span::styled(format!("{}{name:<11}", check(app.stages[i])), fg(color)),
                Span::styled(choice, fg(MUTED)),
            ])
        })
        .collect();
    list(f, stages, "Stages", rows, app.row());
    let chosen: Vec<_> = FEATURES
        .iter()
        .zip(c.features)
        .filter(|(_, on)| *on && app.stages[7])
        .map(|(feature, _)| feature)
        .collect();
    let mut lines = if app.detail {
        let mut lines = vec![line("trades ─▶ normalize ─▶ integrity ─▶ merge", IVORY)];
        if app.inputs[1] && app.stages[5] {
            lines.push(line("depth  ─▶ normalize ─▶ order book", IVORY));
        }
        lines.push(line(
            format!("            └─▶ {} bars", SAMPLING[c.sampling]),
            GOLD,
        ));
        for (i, feature) in chosen.iter().enumerate() {
            let branch = if i + 1 == chosen.len() { "└" } else { "├" };
            lines.push(line(format!("   {branch}─▶ {}", feature.id), IVORY));
            lines.push(line(
                format!(
                    "   {}     uses {}",
                    if branch == "└" { " " } else { "│" },
                    feature.shares
                ),
                MUTED,
            ));
        }
        let shared = chosen
            .iter()
            .filter(|f| f.shares.contains("signed volume"))
            .count();
        if shared > 1 {
            lines.push(line(
                format!("Shared: signed volume computed once for {shared} features."),
                CYAN,
            ));
        }
        lines
    } else {
        vec![
            pair("Selected", STAGES[app.row()].0, IVORY),
            pair("Features", format!("{} selected", chosen.len()), IVORY),
            pair("Memory", "no estimate: nothing measured", MUTED),
            Line::default(),
            line("d shows the computational graph.", MUTED),
        ]
    };
    let status = match app.check().first() {
        Some((_, why)) => line(format!("✗ {why}"), CORAL),
        None => line("✓ Dependencies resolve.", GREEN),
    };
    lines.splice(0..0, [status, Line::default()]);
    let title = if app.detail {
        "Computational graph"
    } else {
        "Composition"
    };
    text(f, graph, title, lines);
}

fn features(f: &mut Frame, area: Rect, app: &App) {
    let [names, detail] =
        Layout::horizontal([Constraint::Length(36), Constraint::Min(0)]).areas(area);
    let c = &app.config;
    let mut rows = vec![line(
        format!("Sampling clock: ‹{}›", SAMPLING[c.sampling]),
        GOLD,
    )];
    rows.extend(FEATURES.iter().zip(c.features).map(|(feature, on)| {
        line(
            format!("{}{}", check(on), feature.name),
            if on { IVORY } else { MUTED },
        )
    }));
    list(f, names, "Features", rows, app.row());
    let lines = if app.row() == 0 {
        vec![
            line("A rule that closes each sampled row.", IVORY),
            pair("Choices", SAMPLING.join(", "), IVORY),
            pair(
                "Parameter",
                ["every = 1s", "threshold = 100000", "threshold = 80"][c.sampling],
                IVORY,
            ),
            pair("Warm-up", ["none", "none", "none"][c.sampling], IVORY),
            Line::default(),
            line("Enter or c changes the clock.", MUTED),
        ]
    } else {
        let feature = &FEATURES[app.row() - 1];
        vec![
            line(feature.name, IVORY),
            pair("Kind", feature.kind, IVORY),
            pair(
                "Streams",
                if feature.needs_depth {
                    "trades, depth"
                } else {
                    "trades"
                },
                IVORY,
            ),
            pair(
                "Parameter",
                match feature.extra {
                    [] => "none".into(),
                    extra => extra
                        .iter()
                        .map(|(k, v)| format!("{k}={v}"))
                        .collect::<Vec<_>>()
                        .join(" "),
                },
                IVORY,
            ),
            pair("Shares", feature.shares, CYAN),
            pair("Columns", feature.columns, IVORY),
            pair("Clock", SAMPLING[c.sampling], IVORY),
            pair("Cost", "not measured", MUTED),
        ]
    };
    text(f, detail, "Detail", lines);
}

struct Help {
    what: &'static str,
    unit: &'static str,
    allowed: &'static str,
    depends: &'static str,
    impact: &'static str,
}

const HELP: [Help; 8] = [
    Help {
        what: "Physical form of prices.",
        unit: "type",
        allowed: "decimal, fixed_point, integer_ticks",
        depends: "instrument.tick_size for ticks",
        impact: "width and cost of arithmetic",
    },
    Help {
        what: "Physical form of quantities.",
        unit: "type",
        allowed: "decimal, fixed_point, integer_lots",
        depends: "instrument.lot_size for lots",
        impact: "width and cost of arithmetic",
    },
    Help {
        what: "Book data structure.",
        unit: "component",
        allowed: "btree, dense_ladder (hybrid)",
        depends: "dense_ladder needs integer_ticks",
        impact: "update cost and memory",
    },
    Help {
        what: "Rule that closes each row.",
        unit: "component",
        allowed: "time, dollar, order_flow_imbalance",
        depends: "its own parameters",
        impact: "number of output rows",
    },
    Help {
        what: "Threads that run stages.",
        unit: "threads",
        allowed: "1 to 16 in this demo",
        depends: "execution.scheduler",
        impact: "throughput and memory",
    },
    Help {
        what: "Upper bound for buffers.",
        unit: "bytes",
        allowed: "1 to 64 GiB in this demo",
        depends: "batch_size, workers",
        impact: "backpressure when reached",
    },
    Help {
        what: "Events handed over at once.",
        unit: "events",
        allowed: "1024 to 65536",
        depends: "memory budget",
        impact: "latency against throughput",
    },
    Help {
        what: "Codec of output files.",
        unit: "codec",
        allowed: "zstd, lz4, none",
        depends: "output.format",
        impact: "CPU time against size",
    },
];

fn value(c: &Config, param: usize) -> String {
    match param {
        0 => PRICE[c.price].into(),
        1 => QUANTITY[c.quantity].into(),
        2 => BOOK[c.book].into(),
        3 => SAMPLING[c.sampling].into(),
        4 => c.workers.to_string(),
        5 => format!("{} GiB", c.memory_gib),
        6 => c.batch.to_string(),
        _ => COMPRESSION[c.compression].into(),
    }
}

fn config(f: &mut Frame, area: Rect, app: &App) {
    if app.toml_preview {
        let toml = app.toml();
        let lines: Vec<Line> = toml
            .lines()
            .map(|l| {
                let color = if l.starts_with('[') {
                    GOLD
                } else if l.starts_with('#') {
                    MUTED
                } else {
                    FG
                };
                line(l, color)
            })
            .collect();
        let height = usize::from(area.height.saturating_sub(2));
        let title = format!(
            "Resolved TOML, lines {}-{} of {} (j/k scroll, t closes)",
            app.scroll + 1,
            (app.scroll + height).min(lines.len()),
            lines.len()
        );
        let shown = lines.into_iter().skip(app.scroll).collect();
        text(f, area, &title, shown);
        return;
    }
    let [params, help] = Layout::vertical([Constraint::Min(5), Constraint::Length(10)]).areas(area);
    let c = &app.config;
    let rows = app
        .visible_params()
        .into_iter()
        .map(|i| {
            let changed = value(c, i) != value(&app.saved, i);
            Line::from(vec![
                Span::styled(format!("{:<40}", PARAMS[i]), fg(IVORY)),
                Span::styled(value(c, i), bold(if changed { GOLD } else { FG })),
                Span::styled(if changed { " *" } else { "" }, fg(GOLD)),
            ])
        })
        .collect();
    let title = match &app.search {
        Some(query) => format!("Search: {query}▏"),
        None => "spectra.toml".into(),
    };
    list(f, params, &title, rows, app.row());
    let Some(param) = app.selected_param() else {
        text(
            f,
            help,
            "Parameter",
            vec![line("No parameter matches.", MUTED)],
        );
        return;
    };
    let h = &HELP[param];
    let source = if value(c, param) != value(&app.saved, param) {
        "edited in this session, not saved"
    } else if param >= 6 && value(c, param) == value(&BUILTIN, param) {
        "built-in default (inherited)"
    } else if value(c, param) == value(&BUILTIN, param) {
        "spectra.toml (explicit, equals default)"
    } else {
        "spectra.toml"
    };
    text(
        f,
        help,
        PARAMS[param],
        vec![
            line(h.what, IVORY),
            pair(
                "Effective",
                format!("{}  [{}]", value(c, param), h.unit),
                IVORY,
            ),
            pair("Source", source, IVORY),
            pair("Allowed", h.allowed, IVORY),
            pair("Depends on", h.depends, IVORY),
            pair("Impact", h.impact, IVORY),
            pair("Default", value(&BUILTIN, param), MUTED),
            pair("Docs", "Spectra documentation: Configuration", MUTED),
        ],
    );
}

fn execution(f: &mut Frame, area: Rect, app: &App) {
    let c = app.run_config();
    if app.plan.is_none() {
        let lines = match app.exec {
            Exec::Validating => vec![
                line("Resolving, in order:", IVORY),
                line("  ✓ configuration layers", GREEN),
                line("  ▸ instrument specification and inputs", CYAN),
                line("  · component compatibility", MUTED),
                line("  · execution plan", MUTED),
            ],
            _ => vec![
                line("No prepared plan.", IVORY),
                line("p validates the configuration and prepares one.", MUTED),
            ],
        };
        text(f, area, "Execution plan", lines);
        return;
    }
    let started =
        app.exec.active() || matches!(app.exec, Exec::Completed | Exec::Cancelled | Exec::Failed);
    if !started {
        text(
            f,
            area,
            "Execution plan (frozen)",
            vec![
                pair("Fingerprint", fingerprint(&app.toml()), GOLD),
                pair(
                    "Stages",
                    "parse, normalize, merge, book, sample, features, write",
                    IVORY,
                ),
                pair(
                    "Numerics",
                    format!("{} / {}", PRICE[c.price], QUANTITY[c.quantity]),
                    IVORY,
                ),
                pair("Workers", c.workers.to_string(), IVORY),
                pair(
                    "Memory",
                    format!("budget {} GiB · batch {}", c.memory_gib, c.batch),
                    IVORY,
                ),
                pair(
                    "Total events",
                    "48.0M (from sample dataset metadata)",
                    IVORY,
                ),
                pair(
                    "Pause",
                    "supported: historical input, batch boundary",
                    IVORY,
                ),
                Line::default(),
                line("Editing spectra.toml now does not change this plan.", MUTED),
                line("r starts the simulated run.", GOLD),
            ],
        );
        return;
    }
    let [overall, stages, workers] = Layout::vertical([
        Constraint::Length(5),
        Constraint::Length(4),
        Constraint::Min(4),
    ])
    .areas(area);
    let share = f64::from(app.progress) / f64::from(RUN_TICKS);
    let done = RUN_EVENTS * u64::from(app.progress) / u64::from(RUN_TICKS);
    let running = app.exec == Exec::Running;
    let rate = if running {
        1.5 * f64::from(c.workers)
    } else {
        0.0
    };
    let width = overall.width.saturating_sub(20) as usize;
    text(
        f,
        overall,
        "Overall progress (simulated)",
        vec![
            Line::from(vec![
                Span::styled(bar(share, width), fg(state_color(app.exec))),
                Span::styled(format!(" {:>3.0}%", share * 100.0), bold(IVORY)),
            ]),
            line(
                format!(
                    "{:.1}M of 48.0M events · {rate:.1}M/s · elapsed {}s",
                    done as f64 / 1e6,
                    app.progress * 2
                ),
                IVORY,
            ),
            line(
                format!(
                    "memory {:.1} of {} GiB · queue {}% · integrity: 0 gaps, 0 rejected",
                    0.2 + 0.11 * f64::from(c.workers),
                    c.memory_gib,
                    if running {
                        35 + app.progress * 7 % 40
                    } else {
                        0
                    }
                ),
                MUTED,
            ),
        ],
    );
    let phase = |from: u32, to: u32| {
        if app.progress >= to {
            ("✓", GREEN)
        } else if app.progress >= from && app.exec != Exec::Queued {
            ("▸", CYAN)
        } else {
            ("·", MUTED)
        }
    };
    let stage_line = |names: &[(&'static str, u32, u32)]| {
        Line::from(
            names
                .iter()
                .map(|&(name, from, to)| {
                    let (mark, color) = phase(from, to);
                    Span::styled(format!("{mark} {name:<15}"), fg(color))
                })
                .collect::<Vec<_>>(),
        )
    };
    text(
        f,
        stages,
        "Stages",
        vec![
            stage_line(&[
                ("parse", 0, 10),
                ("normalize", 0, 11),
                ("merge", 1, 12),
                ("order book", 2, 13),
            ]),
            stage_line(&[("sampling", 2, 14), ("features", 3, 15), ("write", 4, 16)]),
        ],
    );
    let worker = |w: u32| {
        let busy = if running {
            55 + (w * 37 + app.progress * 11) % 45
        } else {
            0
        };
        let name =
            ["parse", "normalize", "book", "features"][((w + app.progress / 4) % 4) as usize];
        (busy, name)
    };
    let rows = (0..c.workers)
        .map(|w| {
            let (busy, name) = worker(w);
            Line::from(vec![
                Span::styled(format!("w{w:<3}{name:<11}"), fg(IVORY)),
                Span::styled(bar(f64::from(busy) / 100.0, 16), fg(CYAN)),
                Span::styled(format!(" {busy:>3}% busy"), fg(MUTED)),
            ])
        })
        .collect();
    let selected = app.row().min(c.workers as usize - 1);
    if app.detail {
        let (busy, name) = worker(selected as u32);
        text(
            f,
            workers,
            &format!("Worker w{selected}"),
            vec![
                pair("Assigned", format!("{name} batches, BTCUSDT"), IVORY),
                pair("Queue", format!("{} batches", busy / 20), IVORY),
                pair("Idle", format!("{}%", 100 - busy), IVORY),
                pair(
                    "Blocked on",
                    if busy == 0 {
                        "not scheduled"
                    } else if busy < 70 {
                        "upstream batches"
                    } else {
                        "nothing"
                    },
                    IVORY,
                ),
                pair("Errors", "none", GREEN),
            ],
        );
    } else {
        list(f, workers, "Workers", rows, selected);
    }
}

fn benchmarks(f: &mut Frame, area: Rect, app: &App) {
    let [views, chart] = Layout::vertical([Constraint::Length(5), Constraint::Min(0)]).areas(area);
    let rows = vec![
        line("Order book throughput", IVORY),
        line("Update latency distribution", IVORY),
        line("Memory consumption", IVORY),
    ];
    list(f, views, "Benchmark views", rows, app.row());
    let mut lines = vec![
        line("ILLUSTRATIVE VALUES. Nothing was measured.", CORAL),
        Line::default(),
    ];
    let width = chart.width.saturating_sub(34) as usize;
    match app.row() {
        0 => {
            for (name, share) in [("btree", 0.42), ("dense_ladder", 0.88)] {
                lines.push(Line::from(vec![
                    Span::styled(format!("{name:<14}"), fg(IVORY)),
                    Span::styled(bar(share, width), fg(CYAN)),
                    Span::styled(format!(" {:>3.0} units", share * 100.0), fg(MUTED)),
                ]));
            }
        }
        1 => {
            lines.push(line("latency bucket  share of updates", MUTED));
            for (bucket, share) in [
                ("p0-p50", 1.0),
                ("p50-p90", 0.6),
                ("p90-p99", 0.18),
                ("p99+", 0.05),
            ] {
                lines.push(Line::from(vec![
                    Span::styled(format!("{bucket:<14}"), fg(IVORY)),
                    Span::styled(bar(share, width), fg(VIOLET)),
                ]));
            }
        }
        _ => {
            lines.push(line(
                "btree         ▁▂▂▃▃▃▄▄   grows with live levels",
                IVORY,
            ));
            lines.push(line("dense_ladder  ▅▅▅▅▅▅▅▅   fixed by capacity", IVORY));
        }
    }
    lines.push(Line::default());
    lines.push(line(
        "A real view ranks only results that pass equivalence checks.",
        MUTED,
    ));
    text(f, chart, "Explorer (mock)", lines);
}

const TRIALS: [(&str, u32, u32, &str); 5] = [
    ("btree        w=4", 41, 30, "pareto"),
    ("dense_ladder w=4", 63, 42, "pareto"),
    ("dense_ladder w=8", 92, 55, "pareto"),
    ("dense_ladder w=16", 90, 81, "dominated"),
    ("btree        w=64", 0, 0, "invalid: over budget"),
];

fn optimization(f: &mut Frame, area: Rect, app: &App) {
    let [summary, trials] =
        Layout::vertical([Constraint::Length(6), Constraint::Min(0)]).areas(area);
    text(
        f,
        summary,
        "Study (mock)",
        vec![
            pair("Objectives", "maximize throughput, minimize memory", IVORY),
            pair(
                "Space",
                "order_book.implementation × execution.workers",
                IVORY,
            ),
            pair(
                "State",
                if app.study_paused {
                    "paused"
                } else {
                    "running: 5 of 40 trials"
                },
                if app.study_paused { GOLD } else { CYAN },
            ),
            line("ILLUSTRATIVE VALUES. Nothing was measured.", CORAL),
        ],
    );
    let rows = TRIALS
        .iter()
        .map(|&(name, throughput, memory, note)| {
            let color = match note {
                "pareto" => GREEN,
                "dominated" => MUTED,
                _ => CORAL,
            };
            line(
                format!("{name:<19}{throughput:>4} thr {memory:>4} mem  {note}"),
                color,
            )
        })
        .collect();
    list(f, trials, "Trials", rows, app.row());
}

fn results(f: &mut Frame, area: Rect, app: &App) {
    let [runs, report] = Layout::vertical([Constraint::Length(5), Constraint::Min(0)]).areas(area);
    let finished = matches!(app.exec, Exec::Completed | Exec::Cancelled | Exec::Failed);
    let current = if finished {
        line(
            format!(
                "#4  this session         {}",
                app.exec.label().to_lowercase()
            ),
            state_color(app.exec),
        )
    } else {
        line("#4  this session         no finished run", MUTED)
    };
    let rows = vec![
        current,
        line("#3  trade-only bars      completed (invented)", FG),
        line("#2  depth replay         failed (invented)", CORAL),
    ];
    list(f, runs, "Run history", rows, app.row());
    let c = app.run_config();
    let lines = match app.row() {
        0 if finished => {
            let complete = app.exec == Exec::Completed;
            let columns: Vec<_> = FEATURES
                .iter()
                .zip(c.features)
                .filter(|(_, on)| *on)
                .map(|(feature, _)| feature.columns)
                .collect();
            let mut lines = vec![
                pair("Outcome", app.exec.label(), state_color(app.exec)),
                pair(
                    "Events",
                    format!("{:.1}M of 48.0M (simulated)", 3.0 * f64::from(app.progress)),
                    IVORY,
                ),
                pair("Integrity", "0 gaps · 0 rejected · 0 overflows", IVORY),
                pair(
                    "Output",
                    if complete {
                        "published (nothing is written)"
                    } else {
                        "not published"
                    },
                    IVORY,
                ),
                pair("Columns", columns.join(", "), IVORY),
                pair(
                    "Numerics",
                    format!("{} / {}", PRICE[c.price], QUANTITY[c.quantity]),
                    IVORY,
                ),
                pair("Book", BOOK[c.book], IVORY),
            ];
            if app.detail {
                lines.push(pair("Workers", c.workers.to_string(), IVORY));
                lines.push(pair("Clock", SAMPLING[c.sampling], IVORY));
                lines.push(pair("Next", "r runs the same plan again", MUTED));
            }
            lines
        }
        0 => vec![line("Finish or cancel a run to see its report.", MUTED)],
        1 => vec![
            pair("Outcome", "COMPLETED (invented example)", GREEN),
            pair(
                "Stages",
                "parse, normalize, integrity, sampling, write",
                IVORY,
            ),
        ],
        _ => vec![
            pair("Outcome", "FAILED (invented example)", CORAL),
            pair("Stage", "order book", IVORY),
            pair("Cause", "sequence gap with no later snapshot", IVORY),
            pair(
                "Recovery",
                "resume from the last verified checkpoint",
                IVORY,
            ),
        ],
    };
    text(f, report, "Report", lines);
}

fn diagnostics(f: &mut Frame, area: Rect, app: &App) {
    let [problems, detail] =
        Layout::vertical([Constraint::Length(6), Constraint::Min(0)]).areas(area);
    let rows = if app.errors.is_empty() {
        vec![line(
            if app.validated {
                "✓ The last validation passed."
            } else {
                "No validation result. v validates."
            },
            if app.validated { GREEN } else { MUTED },
        )]
    } else {
        app.errors
            .iter()
            .map(|(at, _)| line(format!("✗ {at}"), CORAL))
            .collect()
    };
    list(f, problems, "Problems", rows, app.row());
    let mut lines = Vec::new();
    if let Some((at, why)) = app.errors.get(app.row()) {
        lines.push(pair("Where", *at, IVORY));
        lines.push(line(why.clone(), CORAL));
        lines.push(Line::default());
        lines.push(line("Enter goes to the setting that resolves it.", GOLD));
    } else {
        lines.push(line("Integrity counters appear here during a run:", IVORY));
        lines.push(line(
            "invalid events, timestamp regressions, sequence gaps,",
            MUTED,
        ));
        lines.push(line(
            "duplicates, recoveries, conversion failures, overflow.",
            MUTED,
        ));
    }
    text(f, detail, "Detail", lines);
}

fn overlay(f: &mut Frame, body: Rect, app: &App) {
    let lines = match app.overlay {
        Overlay::None => return,
        Overlay::Help => vec![
            line(
                "1-9 0 - =  views         Tab / Shift+Tab  next, previous",
                IVORY,
            ),
            line(
                "j / k      move          g / G            first, last",
                IVORY,
            ),
            line(
                "Enter      open          Space            toggle, pause",
                IVORY,
            ),
            line(
                "e  h  l    edit value    /                search parameters",
                IVORY,
            ),
            line("t          TOML preview  d                details", IVORY),
            line(
                "v  p  r    validate, prepare, run         x  cancel run",
                IVORY,
            ),
            line("u  Ctrl+r  undo, redo    Ctrl+s           save", IVORY),
            line(
                ": Ctrl+p   palette       q                detach or quit",
                IVORY,
            ),
        ],
        Overlay::Palette => vec![
            line("v   Validate configuration", IVORY),
            line("p   Prepare execution plan", IVORY),
            line("r   Run prepared plan", IVORY),
            line("t   Preview TOML", IVORY),
        ],
        Overlay::ConfirmCancel => vec![
            line("Cancel this run?", IVORY),
            line("Staged output will not be published.", CORAL),
            line("y confirms, n keeps running.", GOLD),
        ],
        Overlay::Detached => vec![
            line("Detached. The run was not cancelled.", IVORY),
            line("A real terminal would exit here and attach later.", MUTED),
            line("Enter attaches again. q quits the demonstration.", GOLD),
        ],
    };
    let title = match app.overlay {
        Overlay::Help => "Help",
        Overlay::Palette => "Command palette",
        Overlay::ConfirmCancel => "Confirm",
        _ => "Detached",
    };
    let width = 66.min(body.width);
    let height = (lines.len() as u16 + 2).min(body.height);
    let area = Rect::new(
        body.x + (body.width - width) / 2,
        body.y + (body.height - height) / 2,
        width,
        height,
    );
    f.render_widget(Clear, area);
    f.render_widget(Block::new().style(Style::new().bg(SURFACE).fg(FG)), area);
    text(f, area, title, lines);
}
