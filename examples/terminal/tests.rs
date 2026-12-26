//! Frames are rendered with Ratatui's `TestBackend`. The same frames are what
//! the documentation preview shows, so the website cannot drift from this code.
//!
//! `SPECTRA_WRITE_FRAMES=1 cargo test --example terminal` rewrites
//! `docs/data/terminal/`; without the variable the test fails if they are stale.
//!
//! The dictionary encoding of cells follows the idea of FinThesis
//! `engine/src/tui/frames.rs`; the format and code are Spectra's.

use crate::{palette, state::*, view};
use ratatui::{Terminal, backend::TestBackend, buffer::Buffer, style::Color, style::Modifier};
use serde_json::{Map, Value, json};
use std::collections::{HashMap, VecDeque};

fn draw(app: &App, width: u16, height: u16) -> Buffer {
    let mut terminal = Terminal::new(TestBackend::new(width, height)).unwrap();
    terminal.draw(|f| view::render(f, app)).unwrap();
    terminal.backend().buffer().clone()
}

fn screen_text(app: &App, width: u16, height: u16) -> String {
    let buffer = draw(app, width, height);
    buffer
        .content
        .chunks(usize::from(width))
        .map(|row| row.iter().map(|c| c.symbol()).collect::<String>() + "\n")
        .collect()
}

/// Keys as the preview names them. `.` is one step of simulated time.
fn press(app: &mut App, key: &str) {
    match key {
        "." => app.tick(),
        "Enter" => app.key(Key::Enter),
        "Esc" => app.key(Key::Esc),
        "Space" => app.key(Key::Char(' ')),
        other => app.key(Key::Char(other.chars().next().unwrap())),
    }
}

fn presses(app: &mut App, keys: &str) {
    for key in keys.split_whitespace() {
        press(app, key);
    }
}

/// The seventeen steps of the demonstration workflow.
const TOUR: [(&str, &str, &str); 17] = [
    (
        "Open a sample project",
        "Enter runs the highlighted dashboard action.",
        "Enter",
    ),
    (
        "Select input datasets",
        "Depth is added to the trades already selected.",
        "3 j Space",
    ),
    (
        "Open an existing TOML configuration",
        "The project's spectra.toml opens in the schema-driven editor.",
        "2 Enter",
    ),
    (
        "Change the numerical representation",
        "Price goes from decimal to fixed_point.",
        "e",
    ),
    (
        "Select an order book implementation",
        "dense_ladder is chosen. The browser says it needs integer ticks; nothing else is changed for you.",
        "4 j Enter",
    ),
    (
        "Configure a sampling rule",
        "The sampling clock goes from time to dollar bars.",
        "6 Enter",
    ),
    (
        "Add several features",
        "OFI, spatial absorption, EWMA volatility and VPIN.",
        "j Space j j Space j j Space j Space",
    ),
    (
        "Inspect the computational graph",
        "Shared intermediates are listed under each feature.",
        "5 d",
    ),
    (
        "Adjust worker count and memory budget",
        "Eight workers and 8 GiB.",
        "= j j j j l l j l",
    ),
    (
        "Preview the resulting TOML",
        "The document that the choices resolve to; j scrolls down.",
        "t j",
    ),
    (
        "Validate the configuration",
        "Validation shows what it is doing, then fails on purpose.",
        "t v .",
    ),
    (
        "Resolve the compatibility error",
        "Diagnostics leads to the parameter. Price becomes integer_ticks and validation passes.",
        "- Enter e v .",
    ),
    (
        "Prepare an execution plan",
        "The configuration is frozen and fingerprinted.",
        "p .",
    ),
    (
        "Start a simulated execution",
        "Queued, starting, running.",
        "r . .",
    ),
    (
        "Inspect progress and workers",
        "Simulated time advances; one worker is opened.",
        ". . . . j d",
    ),
    (
        "Pause and resume",
        "Pause takes effect at a batch boundary.",
        "Space . Space .",
    ),
    (
        "Inspect the final report",
        "The run completes and Results shows what it used.",
        ". . . . . . . . . . . . 0 Enter",
    ),
];

fn after(keys: &str) -> App {
    let mut app = App::default();
    presses(&mut app, keys);
    app
}

fn tour_until(step: usize) -> App {
    let mut app = App::default();
    for (_, _, keys) in &TOUR[..step] {
        presses(&mut app, keys);
    }
    app
}

#[test]
fn tour_reaches_each_promised_state() {
    assert!(tour_until(1).project_open);
    assert_eq!(tour_until(2).inputs, [true, true, false]);
    assert!(tour_until(3).config_open);
    assert_eq!(PRICE[tour_until(4).config.price], "fixed_point");
    let app = tour_until(5);
    assert_eq!(BOOK[app.config.book], "dense_ladder");
    assert!(app.message.contains("integer_ticks"));
    assert_eq!(SAMPLING[tour_until(6).config.sampling], "dollar");
    assert_eq!(
        tour_until(7).config.features,
        [true, false, true, false, true, true]
    );
    assert!(screen_text(&tour_until(8), 100, 30).contains("Shared: signed volume"));
    let app = tour_until(9);
    assert_eq!((app.config.workers, app.config.memory_gib), (8, 8));
    assert!(screen_text(&tour_until(10), 100, 30).contains("price = \"fixed_point\""));
    let app = tour_until(11);
    assert_eq!(app.exec, Exec::Invalid);
    assert_eq!(app.errors.len(), 1);
    let app = tour_until(12);
    assert_eq!((app.exec, app.validated), (Exec::Draft, true));
    assert_eq!(tour_until(13).exec, Exec::Prepared);
    assert_eq!(tour_until(14).exec, Exec::Running);
    assert!(screen_text(&tour_until(15), 100, 30).contains("Worker w1"));
    let app = tour_until(16);
    assert_eq!((app.exec, app.progress), (Exec::Running, 4));
    let app = tour_until(17);
    assert_eq!(app.exec, Exec::Completed);
    assert!(screen_text(&app, 100, 30).contains("48.0M of 48.0M"));
}

#[test]
fn state_machine_has_no_shortcuts() {
    use Exec::*;
    assert!(!Draft.can_become(Queued));
    assert!(!Invalid.can_become(Queued));
    assert!(!Running.can_become(Paused));
    assert!(!Paused.can_become(Running));
    assert!(Cancelling.can_become(Cancelled));
}

#[test]
fn closing_the_view_is_not_cancelling() {
    let mut app = tour_until(14);
    presses(&mut app, "q");
    assert!(!app.quit);
    presses(&mut app, ". Enter .");
    assert_eq!(app.exec, Exec::Running);
    presses(&mut app, "x n");
    assert_eq!(app.exec, Exec::Running);
    presses(&mut app, "x y .");
    assert_eq!(app.exec, Exec::Cancelled);
}

#[test]
fn a_prepared_or_running_plan_is_not_mutated_by_edits() {
    let mut app = tour_until(14);
    let frozen = app.plan.clone();
    presses(&mut app, "= e");
    assert_eq!(app.plan, frozen);
    assert_eq!(app.exec, Exec::Running);
    let mut app = tour_until(13);
    presses(&mut app, "= e");
    assert_eq!((app.exec, app.plan), (Exec::Draft, None));
}

#[test]
fn search_takes_printable_keys_as_text() {
    let mut app = after("/ w o r k");
    assert!(!app.quit);
    assert_eq!(
        app.selected_param().map(|i| PARAMS[i]),
        Some("execution.workers")
    );
    app.key(Key::Enter);
    assert_eq!(app.selected_param(), Some(4));
}

#[test]
fn every_toml_preview_parses() {
    for price in 0..PRICE.len() {
        for book in 0..BOOK.len() {
            for sampling in 0..SAMPLING.len() {
                let mut app = App::default();
                app.config.price = price;
                app.config.book = book;
                app.config.sampling = sampling;
                app.config.features = [true; 6];
                app.inputs = [true; 3];
                let value: toml::Table = toml::from_str(&app.toml()).unwrap();
                assert_eq!(value["schema_version"].as_integer(), Some(1));
                assert_eq!(value["features"].as_table().unwrap().len(), 6);
            }
        }
    }
}

/// A seeded walk over every key; `debug_assert` catches illegal transitions.
#[test]
fn random_keys_never_panic_at_any_size() {
    const KEYS: [Key; 34] = {
        use Key::*;
        [
            Char('1'),
            Char('2'),
            Char('3'),
            Char('4'),
            Char('5'),
            Char('6'),
            Char('7'),
            Char('8'),
            Char('9'),
            Char('0'),
            Char('-'),
            Char('='),
            Char('j'),
            Char('k'),
            Char('G'),
            Char(' '),
            Enter,
            Esc,
            Tab,
            Char('e'),
            Char('h'),
            Char('l'),
            Char('v'),
            Char('p'),
            Char('r'),
            Char('x'),
            Char('y'),
            Char('n'),
            Char('t'),
            Char('d'),
            Char('/'),
            Char('?'),
            Char('u'),
            Char(':'),
        ]
    };
    let mut app = App::default();
    let mut seed = 1_u64;
    for step in 0..20_000 {
        seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1);
        app.key(KEYS[(seed >> 33) as usize % KEYS.len()]);
        if seed.is_multiple_of(3) {
            app.tick();
        }
        if step % 50 == 0 {
            for (w, h) in [(80, 24), (100, 30), (200, 60), (30, 8), (1, 1)] {
                draw(&app, w, h);
            }
        }
    }
}

#[test]
fn small_windows_say_what_they_need() {
    assert!(screen_text(&App::default(), 60, 20).contains("needs 80x24"));
}

#[test]
fn reduced_colour_modes_drop_rgb() {
    for depth in [palette::Depth::Indexed, palette::Depth::Mono] {
        let mut buffer = draw(&tour_until(8), 100, 30);
        depth.apply(&mut buffer);
        assert!(
            buffer
                .content
                .iter()
                .all(|c| !matches!(c.fg, Color::Rgb(..)) && !matches!(c.bg, Color::Rgb(..)))
        );
    }
}

/// Documents the terminal would write, for `feature-terminal.spec.ts`, which
/// resolves them against the proposed configuration schema.
fn samples() -> String {
    let mut all = App::default();
    all.inputs = [true, true, false];
    all.config.features = [true; 6];
    all.config.price = 1;
    all.config.quantity = 1;
    all.config.sampling = 2;
    let samples = json!({
        "initial": {"toml": after("").toml(), "valid": true},
        "dense_fixed_point": {"toml": tour_until(10).toml(), "valid": false},
        "resolved": {"toml": tour_until(12).toml(), "valid": true},
        "every_feature": {"toml": all.toml(), "valid": true},
    });
    serde_json::to_string_pretty(&samples).unwrap() + "\n"
}

// Preview export.

fn hex(color: Color) -> String {
    match color {
        Color::Rgb(r, g, b) => format!("#{r:02x}{g:02x}{b:02x}"),
        _ => String::new(),
    }
}

struct Frames {
    width: u16,
    height: u16,
    styles: Vec<(String, String, bool)>,
    lines: Vec<Vec<(String, usize)>>,
    style_ids: HashMap<(String, String, bool), usize>,
    line_ids: HashMap<Vec<(String, usize)>, usize>,
    nodes: Vec<(Vec<usize>, Map<String, Value>, String)>,
    node_ids: HashMap<String, usize>,
}

impl Frames {
    fn new(width: u16, height: u16) -> Self {
        Self {
            width,
            height,
            styles: Vec::new(),
            lines: Vec::new(),
            style_ids: HashMap::new(),
            line_ids: HashMap::new(),
            nodes: Vec::new(),
            node_ids: HashMap::new(),
        }
    }

    fn node(&mut self, app: &App) -> (usize, bool) {
        let identity = format!("{app:?}");
        if let Some(&id) = self.node_ids.get(&identity) {
            return (id, false);
        }
        let buffer = draw(app, self.width, self.height);
        let mut rows = Vec::new();
        for cells in buffer.content.chunks(usize::from(self.width)) {
            let mut runs: Vec<(String, usize)> = Vec::new();
            for cell in cells {
                let (mut fg, mut bg) = (hex(cell.fg), hex(cell.bg));
                if cell.modifier.contains(Modifier::REVERSED) {
                    std::mem::swap(&mut fg, &mut bg);
                }
                let style = (fg, bg, cell.modifier.contains(Modifier::BOLD));
                let next = self.styles.len();
                let id = *self.style_ids.entry(style.clone()).or_insert(next);
                if id == next {
                    self.styles.push(style);
                }
                match runs.last_mut() {
                    Some(run) if run.1 == id => run.0 += cell.symbol(),
                    _ => runs.push((cell.symbol().to_string(), id)),
                }
            }
            let next = self.lines.len();
            let id = *self.line_ids.entry(runs.clone()).or_insert(next);
            if id == next {
                self.lines.push(runs);
            }
            rows.push(id);
        }
        let id = self.nodes.len();
        let say = format!("{}. {}", SCREENS[app.index()].2, app.message);
        self.nodes.push((rows, Map::new(), say));
        self.node_ids.insert(identity, id);
        (id, true)
    }

    /// Records every state reachable with `keys` where `allowed` holds.
    fn explore(&mut self, mut start: App, keys: &[&str], allowed: fn(&App, &str) -> bool) -> usize {
        start.message.clear();
        let (first, _) = self.node(&start);
        let mut queue = VecDeque::from([(first, start)]);
        while let Some((from, app)) = queue.pop_front() {
            assert!(self.nodes.len() < 20_000, "a preview scene does not close");
            for &key in keys.iter().filter(|&&key| allowed(&app, key)) {
                let mut next = app.clone();
                press(&mut next, key);
                // Undo history is not offered in free exploration.
                next.clear_history();
                let (to, new) = self.node(&next);
                self.nodes[from].1.insert(key.to_string(), json!(to));
                if new {
                    queue.push_back((to, next));
                }
            }
        }
        first
    }

    fn finish(self, scenes: Vec<Value>, tour: Vec<Value>, start: usize) -> String {
        let nodes: Vec<Value> = self
            .nodes
            .into_iter()
            .map(|(rows, edges, say)| json!({"rows": rows, "next": edges, "say": say}))
            .collect();
        let out = json!({
            "note": "Generated by examples/terminal/tests.rs. Simulated interface; do not edit.",
            "width": self.width,
            "height": self.height,
            "styles": self.styles,
            "lines": self.lines,
            "nodes": nodes,
            "scenes": scenes,
            "tour": {"start": start, "steps": tour},
        });
        serde_json::to_string(&out).unwrap() + "\n"
    }
}

fn always(_: &App, _: &str) -> bool {
    true
}

// Scenes record a bounded subset of the keys, to keep the download small. The
// preview says so when a key is not recorded in a state.

/// Only the price representation and the order book are edited.
fn editable(app: &App, key: &str) -> bool {
    match key {
        "e" => (app.row() == 0 || app.row() == 2) && !app.toml_preview,
        "t" => app.row() == 0 || app.toml_preview,
        _ => true,
    }
}

fn featured(app: &App, key: &str) -> bool {
    key != "Space" || matches!(app.row(), 1 | 3 | 5 | 6)
}

/// Workers are inspected while paused, and resuming needs the first worker
/// selected with details closed; dialogs open every fourth step.
fn monitored(app: &App, key: &str) -> bool {
    match key {
        "j" | "k" | "d" => app.exec == Exec::Paused,
        // Resume with the list restored, so a selection is not carried on.
        "Space" => !app.detail && app.row() == 0,
        "q" => app.exec.active() && app.progress.is_multiple_of(4),
        "x" => app.progress.is_multiple_of(4),
        _ => true,
    }
}

fn frames(width: u16, height: u16) -> String {
    let mut out = Frames::new(width, height);

    let mut tour = Vec::new();
    let mut app = App::default();
    let (start, _) = out.node(&app);
    for (title, note, keys) in TOUR {
        let presses: Vec<Value> = keys
            .split_whitespace()
            .map(|key| {
                press(&mut app, key);
                json!({"key": key, "node": out.node(&app).0})
            })
            .collect();
        tour.push(json!({"title": title, "note": note, "presses": presses}));
    }

    let open = || after("Enter 2 Enter 3 j Space 1");
    let at = |keys: &str| {
        let mut app = open();
        presses(&mut app, keys);
        app.clear_history();
        app
    };
    let mut scene = |id: &str, title: &str, hint: &str, app: App, keys: &[&str], allowed| {
        let node = out.explore(app, keys, allowed);
        json!({"id": id, "title": title, "hint": hint, "start": node, "keys": keys})
    };
    let scenes = vec![
        scene(
            "dashboard",
            "Main dashboard",
            "Move through the actions; ? opens help, : the palette.",
            at(""),
            &["j", "k", "?", ":", "Esc"],
            always,
        ),
        scene(
            "config",
            "Configuration editor",
            "e changes the price representation or the order book, t previews TOML, v validates and . advances time.",
            at("="),
            &["j", "k", "e", "t", "v", ".", "Esc"],
            editable,
        ),
        scene(
            "components",
            "Component browser",
            "Enter uses an implementation. Incompatible choices say why.",
            at("4"),
            &["j", "k", "Enter", "d"],
            always,
        ),
        scene(
            "pipeline",
            "Pipeline builder",
            "Space toggles optional stages; d shows the graph.",
            at("6 j Space j j Space j j j Space 5"),
            &["j", "k", "Space", "d"],
            always,
        ),
        scene(
            "features",
            "Feature selection",
            "Space toggles a feature; c changes the sampling clock.",
            at("6"),
            &["j", "k", "Space", "c"],
            featured,
        ),
        scene(
            "execution",
            "Execution monitor",
            "r runs, . advances time, Space pauses. Pause to inspect workers; x cancels, q detaches.",
            at("p ."),
            &[
                "r", ".", "Space", "j", "k", "d", "x", "y", "n", "q", "Enter",
            ],
            monitored,
        ),
        scene(
            "benchmarks",
            "Benchmark explorer",
            "Three views of invented values.",
            at("8"),
            &["j", "k"],
            always,
        ),
        scene(
            "optimization",
            "Optimization study",
            "Space pauses and resumes the mock study.",
            at("9"),
            &["j", "k", "Space"],
            always,
        ),
        scene(
            "history",
            "Run history",
            "Enter expands the report.",
            at("= j j j j l l p . r . . . . . . . . . . . . . . . . . 0"),
            &["j", "k", "Enter"],
            always,
        ),
        scene(
            "diagnostics",
            "Diagnostic details",
            "Two problems. Enter goes to the fix; v then . validates again; - returns here.",
            at("4 j Enter 6 j j j Space v . -"),
            &["j", "k", "Enter", "e", "Space", "v", ".", "-"],
            |app, key| match key {
                "e" => app.screen == Screen::Config && app.row() == 0,
                "Space" => app.screen == Screen::Features,
                "Enter" => app.screen == Screen::Diagnostics,
                _ => true,
            },
        ),
    ];
    out.finish(scenes, tour, start)
}

#[test]
fn exported_frames_are_current() {
    let folder = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("docs/data/terminal");
    for (name, fresh) in [
        ("frames-80x24.json", frames(80, 24)),
        ("frames-100x30.json", frames(100, 30)),
        ("samples.json", samples()),
    ] {
        let path = folder.join(name);
        if std::env::var_os("SPECTRA_WRITE_FRAMES").is_some() {
            std::fs::create_dir_all(&folder).unwrap();
            std::fs::write(&path, &fresh).unwrap();
        } else {
            let stored = std::fs::read_to_string(&path).unwrap_or_default();
            assert!(
                stored == fresh,
                "{} is stale: run SPECTRA_WRITE_FRAMES=1 cargo test --example terminal",
                path.display()
            );
        }
    }
}
