//! Deterministic mock state of the proposed Spectra Terminal.
//!
//! Nothing here reads data or computes anything. "Time" is the number of calls
//! to [`App::tick`], and every number shown is derived from it and from the
//! chosen configuration, so the same key sequence always gives the same frames.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Key {
    Char(char),
    Ctrl(char),
    Enter,
    Esc,
    Tab,
    BackTab,
    Up,
    Down,
    Left,
    Right,
    Backspace,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Screen {
    Dashboard,
    Projects,
    Inputs,
    Components,
    Pipeline,
    Features,
    Execution,
    Benchmarks,
    Optimization,
    Results,
    Diagnostics,
    Config,
}

/// Screen, navigation key and title, in navigation order.
pub const SCREENS: [(Screen, char, &str); 12] = [
    (Screen::Dashboard, '1', "Dashboard"),
    (Screen::Projects, '2', "Projects"),
    (Screen::Inputs, '3', "Inputs"),
    (Screen::Components, '4', "Components"),
    (Screen::Pipeline, '5', "Pipeline"),
    (Screen::Features, '6', "Features"),
    (Screen::Execution, '7', "Execution"),
    (Screen::Benchmarks, '8', "Benchmarks"),
    (Screen::Optimization, '9', "Optimization"),
    (Screen::Results, '0', "Results"),
    (Screen::Diagnostics, '-', "Diagnostics"),
    (Screen::Config, '=', "Config"),
];

/// The proposed execution state machine.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Exec {
    Draft,
    Validating,
    Invalid,
    Prepared,
    Queued,
    Starting,
    Running,
    Pausing,
    Paused,
    Resuming,
    Cancelling,
    Cancelled,
    Failed,
    Completed,
}

impl Exec {
    pub fn can_become(self, next: Exec) -> bool {
        use Exec::*;
        let allowed: &[Exec] = match self {
            Draft => &[Validating],
            Validating => &[Draft, Invalid, Prepared],
            Invalid => &[Draft, Validating],
            Prepared => &[Draft, Validating, Queued],
            Queued => &[Starting, Cancelling],
            Starting => &[Running, Failed, Cancelling],
            Running => &[Pausing, Cancelling, Failed, Completed],
            Pausing => &[Paused, Cancelling, Failed, Completed],
            Paused => &[Resuming, Cancelling, Failed],
            Resuming => &[Running, Cancelling, Failed],
            Cancelling => &[Cancelled, Failed],
            // A new run of the same plan, or back to editing.
            Cancelled | Failed | Completed => &[Draft, Validating, Queued],
        };
        allowed.contains(&next)
    }

    /// A run exists and owns a frozen copy of its configuration.
    pub fn active(self) -> bool {
        use Exec::*;
        matches!(
            self,
            Queued | Starting | Running | Pausing | Paused | Resuming | Cancelling
        )
    }

    pub fn label(self) -> &'static str {
        use Exec::*;
        match self {
            Draft => "DRAFT",
            Validating => "VALIDATING",
            Invalid => "INVALID",
            Prepared => "PREPARED",
            Queued => "QUEUED",
            Starting => "STARTING",
            Running => "RUNNING",
            Pausing => "PAUSING",
            Paused => "PAUSED",
            Resuming => "RESUMING",
            Cancelling => "CANCELLING",
            Cancelled => "CANCELLED",
            Failed => "FAILED",
            Completed => "COMPLETED",
        }
    }
}

pub const PRICE: [&str; 3] = ["decimal", "fixed_point", "integer_ticks"];
pub const QUANTITY: [&str; 3] = ["decimal", "fixed_point", "integer_lots"];
pub const BOOK: [&str; 2] = ["btree", "dense_ladder"];
pub const SAMPLING: [&str; 3] = ["time", "dollar", "order_flow_imbalance"];
pub const COMPRESSION: [&str; 3] = ["zstd", "lz4", "none"];

/// The editable subset of a configuration. Names follow the proposed TOML keys.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Config {
    pub price: usize,
    pub quantity: usize,
    pub book: usize,
    pub sampling: usize,
    pub workers: u32,
    pub memory_gib: u32,
    pub batch: u32,
    pub compression: usize,
    pub features: [bool; 6],
}

/// Built-in defaults of the proposed schema, for the parameters edited here.
pub const BUILTIN: Config = Config {
    price: 0,
    quantity: 0,
    book: 0,
    sampling: 0,
    workers: 1,
    memory_gib: 2,
    batch: 16_384,
    compression: 0,
    features: [false; 6],
};

/// The values of the sample project's `spectra.toml`.
impl Default for Config {
    fn default() -> Self {
        Self {
            price: 0,
            quantity: 0,
            book: 0,
            sampling: 0,
            workers: 4,
            memory_gib: 4,
            batch: 16_384,
            compression: 0,
            features: [false; 6],
        }
    }
}

pub struct Feature {
    pub id: &'static str,
    pub kind: &'static str,
    pub name: &'static str,
    pub needs_depth: bool,
    pub shares: &'static str,
    pub columns: &'static str,
    pub extra: &'static [(&'static str, &'static str)],
}

pub const FEATURES: [Feature; 6] = [
    Feature {
        id: "ofi",
        kind: "order_flow_imbalance",
        name: "Order flow imbalance",
        needs_depth: true,
        shares: "best bid/ask changes",
        columns: "ofi",
        extra: &[],
    },
    Feature {
        id: "kyle",
        kind: "kyle_lambda",
        name: "Kyle's lambda",
        needs_depth: true,
        shares: "signed volume, mid returns",
        columns: "kyle_lambda",
        extra: &[("window", "50")],
    },
    Feature {
        id: "absorption",
        kind: "spatial_absorption",
        name: "Spatial absorption",
        needs_depth: true,
        shares: "signed volume, depth levels",
        columns: "absorption_bid, absorption_ask",
        extra: &[("half_life", "\"15m\""), ("price_bucket_ticks", "10")],
    },
    Feature {
        id: "support",
        kind: "historical_execution_support",
        name: "Historical execution support",
        needs_depth: true,
        shares: "volume by price",
        columns: "support_score, support_distance",
        extra: &[
            ("side", "\"sell\""),
            ("half_life", "\"15m\""),
            ("distance_bps", "50"),
        ],
    },
    Feature {
        id: "volatility",
        kind: "ewma_volatility",
        name: "EWMA volatility",
        needs_depth: false,
        shares: "mid returns",
        columns: "ewma_vol",
        extra: &[("half_life", "\"30s\"")],
    },
    Feature {
        id: "vpin",
        kind: "vpin",
        name: "VPIN",
        needs_depth: false,
        shares: "signed volume",
        columns: "vpin",
        extra: &[("bucket_volume", "\"50\""), ("buckets", "50")],
    },
];

/// Pipeline stages: name, optional, enabled by default.
pub const STAGES: [(&str, bool); 9] = [
    ("Input", false),
    ("Parse", false),
    ("Normalize", false),
    ("Integrity", false),
    ("Merge", true),
    ("Order book", true),
    ("Sampling", false),
    ("Features", true),
    ("Output", false),
];

pub const PARAMS: [&str; 8] = [
    "representation.price",
    "representation.quantity",
    "order_book.implementation",
    "sampling.bars.kind",
    "execution.workers",
    "execution.resources.memory_budget_bytes",
    "execution.resources.batch_size",
    "output.compression",
];

/// Component browser entries: category, name, `true` when it is selectable.
pub const COMPONENTS: [(&str, &str); 7] = [
    ("Order book", "btree"),
    ("Order book", "dense_ladder"),
    ("Decoder", "decimal"),
    ("Decoder", "fixed_point"),
    ("Decoder", "integer_ticks"),
    ("Scheduler", "sequential"),
    ("Scheduler", "cost_aware"),
];

pub const DASHBOARD_ACTIONS: [&str; 5] = [
    "Open sample project",
    "Edit configuration",
    "Build pipeline",
    "Run history",
    "Benchmarks",
];

/// Lines the TOML preview moves by; less than its smallest height.
pub const PAGE: usize = 12;

/// Ticks a simulated run takes and the events it pretends to process.
pub const RUN_TICKS: u32 = 16;
pub const RUN_EVENTS: u64 = 48_000_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Overlay {
    None,
    Help,
    Palette,
    ConfirmCancel,
    Detached,
}

#[derive(Clone, Debug)]
pub struct App {
    pub screen: Screen,
    pub cursor: [usize; 12],
    pub overlay: Overlay,
    pub project_open: bool,
    pub config_open: bool,
    /// trades, depth, liquidations
    pub inputs: [bool; 3],
    pub config: Config,
    pub saved: Config,
    undo: Vec<Config>,
    redo: Vec<Config>,
    pub toml_preview: bool,
    /// First line shown by the TOML preview.
    pub scroll: usize,
    pub detail: bool,
    pub search: Option<String>,
    pub stages: [bool; 9],
    pub scheduler_sequential: bool,
    pub exec: Exec,
    /// Set while validating: whether success yields a prepared plan.
    preparing: bool,
    pub errors: Vec<(&'static str, String)>,
    pub validated: bool,
    /// Configuration frozen when the plan was prepared.
    pub plan: Option<Config>,
    pub progress: u32,
    pub study_paused: bool,
    pub message: String,
    pub quit: bool,
}

impl Default for App {
    fn default() -> Self {
        let config = Config::default();
        Self {
            screen: Screen::Dashboard,
            cursor: [0; 12],
            overlay: Overlay::None,
            project_open: false,
            config_open: false,
            inputs: [true, false, false],
            saved: config.clone(),
            config,
            undo: Vec::new(),
            redo: Vec::new(),
            toml_preview: false,
            scroll: 0,
            detail: false,
            search: None,
            stages: [true; 9],
            scheduler_sequential: false,
            exec: Exec::Draft,
            preparing: false,
            errors: Vec::new(),
            validated: false,
            plan: None,
            progress: 0,
            study_paused: false,
            message: "Press Enter to open the sample project, ? for help.".into(),
            quit: false,
        }
    }
}

impl App {
    pub fn index(&self) -> usize {
        SCREENS.iter().position(|s| s.0 == self.screen).unwrap_or(0)
    }

    pub fn row(&self) -> usize {
        self.cursor[self.index()]
    }

    /// Used by the preview export, where histories would never repeat.
    #[cfg(test)]
    pub fn clear_history(&mut self) {
        self.undo.clear();
        self.redo.clear();
    }

    pub fn dirty(&self) -> bool {
        self.config != self.saved
    }

    /// Parameters that match the search text, as indices into [`PARAMS`].
    pub fn visible_params(&self) -> Vec<usize> {
        let query = self.search.as_deref().unwrap_or("");
        (0..PARAMS.len())
            .filter(|&i| PARAMS[i].contains(query))
            .collect()
    }

    pub fn selected_param(&self) -> Option<usize> {
        self.visible_params().get(self.row()).copied()
    }

    fn rows(&self) -> usize {
        match self.screen {
            Screen::Dashboard => DASHBOARD_ACTIONS.len(),
            Screen::Projects => 3,
            Screen::Inputs => 3,
            Screen::Components => COMPONENTS.len(),
            Screen::Pipeline => STAGES.len(),
            // The sampling clock, then the features.
            Screen::Features => FEATURES.len() + 1,
            Screen::Execution => self.run_config().workers as usize,
            Screen::Benchmarks => 3,
            Screen::Optimization => 5,
            Screen::Results => 3,
            Screen::Diagnostics => self.errors.len().max(1),
            Screen::Config => self.visible_params().len().max(1),
        }
    }

    pub fn run_config(&self) -> &Config {
        self.plan.as_ref().unwrap_or(&self.config)
    }

    fn become_state(&mut self, next: Exec) {
        debug_assert!(self.exec.can_become(next), "{:?} -> {next:?}", self.exec);
        self.exec = next;
    }

    pub fn check(&self) -> Vec<(&'static str, String)> {
        let c = &self.config;
        let mut errors = Vec::new();
        if self.scheduler_sequential && c.workers != 1 {
            errors.push((
                "execution.workers",
                "The sequential scheduler runs exactly one worker.".into(),
            ));
        }
        if c.sampling == 2 && !self.inputs[1] {
            errors.push((
                "input.depth",
                "An order flow imbalance clock needs input.depth.".into(),
            ));
        }
        if !self.inputs[0] && !self.inputs[1] {
            errors.push(("input", "Select at least one trade or depth input.".into()));
        }
        if self.stages[5] && !self.inputs[1] {
            errors.push((
                "input.depth",
                "The order book stage needs a depth input.".into(),
            ));
        }
        if self.stages[5] && c.book == 1 && c.price != 2 {
            errors.push((
                "representation.price",
                "dense_ladder needs representation.price = integer_ticks.".into(),
            ));
        }
        for (feature, _) in FEATURES.iter().zip(c.features).filter(|(_, on)| *on) {
            if !self.stages[7] {
                break;
            }
            if feature.needs_depth && !(self.inputs[1] && self.stages[5]) {
                errors.push((
                    "features",
                    format!("{} needs depth and an order book.", feature.name),
                ));
            }
        }
        errors
    }

    fn edit(&mut self, change: impl FnOnce(&mut Config)) {
        let before = self.config.clone();
        change(&mut self.config);
        if self.config == before {
            return;
        }
        self.undo.push(before);
        self.redo.clear();
        self.invalidate();
    }

    /// Any change to the request discards a validation or prepared plan. A run
    /// in progress keeps its own frozen configuration.
    fn invalidate(&mut self) {
        self.validated = false;
        if matches!(self.exec, Exec::Invalid | Exec::Prepared) {
            self.become_state(Exec::Draft);
            self.plan = None;
            self.message = "Changed: the earlier validation or plan no longer applies.".into();
        } else if self.exec.active() {
            self.message = "Saved for the next run. The active run keeps its frozen plan.".into();
        }
        self.errors.clear();
    }

    fn step_param(&mut self, param: usize, up: bool) {
        let cycle = |value: usize, len: usize| (value + if up { 1 } else { len - 1 }) % len;
        self.edit(|c| match param {
            0 => c.price = cycle(c.price, PRICE.len()),
            1 => c.quantity = cycle(c.quantity, QUANTITY.len()),
            2 => c.book = cycle(c.book, BOOK.len()),
            3 => c.sampling = cycle(c.sampling, SAMPLING.len()),
            4 => {
                c.workers = if up {
                    c.workers + if c.workers == 1 { 1 } else { 2 }
                } else {
                    c.workers.saturating_sub(2)
                }
                .clamp(1, 16)
            }
            5 => {
                c.memory_gib = if up {
                    c.memory_gib * 2
                } else {
                    c.memory_gib / 2
                }
                .clamp(1, 64)
            }
            6 => c.batch = if up { c.batch * 2 } else { c.batch / 2 }.clamp(1024, 65_536),
            _ => c.compression = cycle(c.compression, COMPRESSION.len()),
        });
        if self.message.is_empty() {
            self.message = format!("{} changed.", PARAMS[param]);
        }
    }

    fn validate(&mut self, prepare: bool) {
        if self.exec.active() {
            self.message = "A run is active. Cancel it or wait before preparing another.".into();
            return;
        }
        self.preparing = prepare;
        self.plan = None;
        if self.exec != Exec::Validating {
            self.become_state(Exec::Validating);
        }
        self.message = "Resolving configuration, instrument and inputs...".into();
    }

    fn start(&mut self) {
        if self.exec.active() {
            self.message = "Already running.".into();
        } else if self.plan.is_none() {
            self.message = "Prepare a plan first (p).".into();
        } else {
            self.progress = 0;
            self.become_state(Exec::Queued);
            self.message = if self.plan.as_ref() == Some(&self.config) {
                "Run requested.".into()
            } else {
                "Running the frozen plan. Later edits need p first.".into()
            };
        }
        self.screen = Screen::Execution;
    }

    /// Advances simulated time by one step.
    pub fn tick(&mut self) {
        match self.exec {
            Exec::Validating => {
                self.errors = self.check();
                if !self.errors.is_empty() {
                    self.become_state(Exec::Invalid);
                    self.message = format!(
                        "{} problem(s). Open Diagnostics (-) and press Enter to fix.",
                        self.errors.len()
                    );
                } else if self.preparing {
                    self.validated = true;
                    self.plan = Some(self.config.clone());
                    self.become_state(Exec::Prepared);
                    self.message = "Plan prepared and frozen. Press r to run.".into();
                } else {
                    self.validated = true;
                    self.become_state(Exec::Draft);
                    self.message = "Configuration is valid. Press p to prepare.".into();
                }
            }
            Exec::Queued => {
                self.become_state(Exec::Starting);
                self.message = "Opening inputs and binding the instrument...".into();
            }
            Exec::Starting | Exec::Resuming => {
                self.become_state(Exec::Running);
                self.message = "Running (simulated).".into();
            }
            Exec::Running => {
                self.progress += 1;
                if self.progress >= RUN_TICKS {
                    self.become_state(Exec::Completed);
                    self.message = "Run completed. Results (0) has the report.".into();
                }
            }
            Exec::Pausing => {
                self.become_state(Exec::Paused);
                self.message = "Paused at a batch boundary. Space resumes.".into();
            }
            Exec::Cancelling => {
                self.become_state(Exec::Cancelled);
                self.message = "Cancelled. Staged output was not published.".into();
            }
            _ => {}
        }
    }

    pub fn key(&mut self, key: Key) {
        if self.overlay != Overlay::None {
            return self.overlay_key(key);
        }
        if self.search.is_some() && self.screen == Screen::Config && self.search_key(key) {
            return;
        }
        self.message.clear();
        if self.screen == Screen::Config && self.toml_preview {
            let last = self.toml().lines().count().saturating_sub(PAGE);
            match key {
                Key::Char('j') | Key::Down => {
                    self.scroll = (self.scroll + PAGE).min(last);
                    return;
                }
                Key::Char('k') | Key::Up => {
                    self.scroll = self.scroll.saturating_sub(PAGE);
                    return;
                }
                _ => {}
            }
        }
        match key {
            Key::Char(c) if SCREENS.iter().any(|s| s.1 == c) => {
                self.go(SCREENS.iter().find(|s| s.1 == c).map(|s| s.0).unwrap());
            }
            Key::Tab => self.go(SCREENS[(self.index() + 1) % SCREENS.len()].0),
            Key::BackTab => {
                self.go(SCREENS[(self.index() + SCREENS.len() - 1) % SCREENS.len()].0);
            }
            Key::Char('j') | Key::Down => {
                let i = self.index();
                self.cursor[i] = (self.cursor[i] + 1).min(self.rows() - 1);
            }
            Key::Char('k') | Key::Up => {
                let i = self.index();
                self.cursor[i] = self.cursor[i].saturating_sub(1);
            }
            Key::Char('g') => self.cursor[self.index()] = 0,
            Key::Char('G') => self.cursor[self.index()] = self.rows() - 1,
            Key::Char('?') => self.overlay = Overlay::Help,
            Key::Char(':') | Key::Ctrl('p') => self.overlay = Overlay::Palette,
            Key::Char('v') => self.validate(false),
            Key::Char('p') => {
                self.validate(true);
                self.screen = Screen::Execution;
            }
            Key::Char('r') => self.start(),
            Key::Char('t') => {
                self.screen = Screen::Config;
                self.toml_preview = !self.toml_preview;
                self.scroll = 0;
            }
            Key::Char('d') => self.detail = !self.detail,
            Key::Ctrl('s') => {
                self.saved = self.config.clone();
                self.message = "Saved in memory only: the demonstration writes no file.".into();
            }
            Key::Char('u') => {
                if let Some(previous) = self.undo.pop() {
                    self.redo
                        .push(std::mem::replace(&mut self.config, previous));
                    self.invalidate();
                } else {
                    self.message = "Nothing to undo.".into();
                }
            }
            Key::Ctrl('r') => {
                if let Some(next) = self.redo.pop() {
                    self.undo.push(std::mem::replace(&mut self.config, next));
                    self.invalidate();
                } else {
                    self.message = "Nothing to redo.".into();
                }
            }
            Key::Char('e') => match self.selected_param() {
                Some(param) if self.screen == Screen::Config => self.step_param(param, true),
                _ => self.go(Screen::Config),
            },
            Key::Char('l') | Key::Right if self.screen == Screen::Config => {
                if let Some(param) = self.selected_param() {
                    self.step_param(param, true);
                }
            }
            Key::Char('h') | Key::Left if self.screen == Screen::Config => {
                if let Some(param) = self.selected_param() {
                    self.step_param(param, false);
                }
            }
            Key::Char('/') => {
                self.go(Screen::Config);
                self.cursor[self.index()] = 0;
                self.search = Some(String::new());
            }
            Key::Char(' ') => self.toggle(),
            Key::Enter => self.open(),
            Key::Char('c') if self.screen == Screen::Features => self.step_param(3, true),
            Key::Char('x') if self.exec.active() && self.exec != Exec::Cancelling => {
                self.overlay = Overlay::ConfirmCancel;
            }
            Key::Char('q') | Key::Ctrl('c') => {
                if self.exec.active() && key == Key::Char('q') {
                    self.overlay = Overlay::Detached;
                } else {
                    self.quit = true;
                }
            }
            Key::Esc => {
                self.detail = false;
                self.toml_preview = false;
                self.search = None;
            }
            _ => {}
        }
    }

    fn go(&mut self, screen: Screen) {
        self.screen = screen;
        self.detail = false;
        let i = self.index();
        self.cursor[i] = self.cursor[i].min(self.rows() - 1);
    }

    fn overlay_key(&mut self, key: Key) {
        match (self.overlay, key) {
            (Overlay::ConfirmCancel, Key::Char('y')) => {
                self.overlay = Overlay::None;
                // The run may have finished while the question was open.
                if self.exec.can_become(Exec::Cancelling) {
                    self.become_state(Exec::Cancelling);
                    self.message = "Cancellation requested.".into();
                }
            }
            (Overlay::ConfirmCancel, Key::Char('n') | Key::Esc) => self.overlay = Overlay::None,
            (Overlay::Detached, Key::Enter) => {
                self.overlay = Overlay::None;
                self.message = "Attached again.".into();
            }
            (Overlay::Detached, Key::Char('q')) | (_, Key::Ctrl('c')) => self.quit = true,
            (Overlay::Help | Overlay::Palette, Key::Esc | Key::Char('?' | 'q')) => {
                self.overlay = Overlay::None;
            }
            // Palette entries are the single-key actions themselves.
            (Overlay::Palette, Key::Char(c)) if "vprt".contains(c) => {
                self.overlay = Overlay::None;
                self.key(Key::Char(c));
            }
            _ => {}
        }
    }

    /// Text entry: printable keys go to the query instead of being commands.
    fn search_key(&mut self, key: Key) -> bool {
        let i = self.index();
        match key {
            Key::Char(c) => self.search.get_or_insert_default().push(c),
            Key::Backspace => {
                self.search.get_or_insert_default().pop();
            }
            Key::Esc => self.search = None,
            Key::Enter => {
                // Keep the found parameter selected in the full list.
                let found = self.selected_param().unwrap_or(0);
                self.search = None;
                self.cursor[i] = found;
                return true;
            }
            _ => return false,
        }
        self.cursor[i] = 0;
        true
    }

    fn toggle(&mut self) {
        let row = self.row();
        match self.screen {
            Screen::Inputs => {
                self.inputs[row] = !self.inputs[row];
                self.invalidate();
            }
            Screen::Features if row > 0 => {
                self.edit(|c| c.features[row - 1] = !c.features[row - 1]);
            }
            Screen::Pipeline => {
                let (name, optional) = STAGES[row];
                if optional {
                    self.stages[row] = !self.stages[row];
                    self.invalidate();
                } else {
                    self.message = format!("{name} is required and cannot be disabled.");
                }
            }
            Screen::Execution => match self.exec {
                Exec::Running => {
                    self.become_state(Exec::Pausing);
                    self.message = "Pause requested; waiting for a safe boundary.".into();
                }
                Exec::Paused => {
                    self.become_state(Exec::Resuming);
                    self.message = "Resuming.".into();
                }
                _ => self.message = "Only a running or paused run can be toggled.".into(),
            },
            Screen::Optimization => self.study_paused = !self.study_paused,
            _ => {}
        }
    }

    fn open(&mut self) {
        let row = self.row();
        match self.screen {
            Screen::Dashboard => match row {
                0 => {
                    self.project_open = true;
                    self.go(Screen::Projects);
                    self.message = "Sample project btc_microstructure opened.".into();
                }
                1 => self.go(Screen::Config),
                2 => self.go(Screen::Pipeline),
                3 => self.go(Screen::Results),
                _ => self.go(Screen::Benchmarks),
            },
            Screen::Projects => {
                if row == 0 {
                    self.project_open = true;
                    self.config_open = true;
                    self.go(Screen::Config);
                    self.message = "Opened spectra.toml (sample, in memory).".into();
                } else {
                    self.message = "Only spectra.toml is part of the demonstration.".into();
                }
            }
            Screen::Inputs => self.toggle(),
            Screen::Components => match row {
                0 | 1 => {
                    self.edit(|c| c.book = row);
                    let problem = self.check().into_iter().find(|e| e.0 != "input.depth");
                    self.message = match problem {
                        Some((_, why)) if row == 1 => why,
                        _ => format!("Order book set to {}.", BOOK[row]),
                    };
                }
                2..=4 => {
                    self.edit(|c| c.price = row - 2);
                    self.message = format!("Price representation set to {}.", PRICE[row - 2]);
                }
                _ => {
                    self.scheduler_sequential = row == 5;
                    self.invalidate();
                    self.message = format!("Scheduler set to {}.", COMPONENTS[row].1);
                }
            },
            Screen::Features if row == 0 => self.step_param(3, true),
            Screen::Features => self.toggle(),
            Screen::Diagnostics => {
                let Some(&(at, _)) = self.errors.get(row) else {
                    return;
                };
                match at {
                    "representation.price" | "execution.workers" => {
                        self.go(Screen::Config);
                        self.search = None;
                        let param = PARAMS.iter().position(|p| *p == at).unwrap_or(0);
                        self.cursor[self.index()] = param;
                        self.message = "Change it with e or h/l, then validate with v.".into();
                    }
                    "features" => self.go(Screen::Features),
                    _ => self.go(Screen::Inputs),
                }
            }
            Screen::Results => self.detail = !self.detail,
            _ => self.detail = !self.detail,
        }
    }

    /// The configuration as it would be written to disk.
    pub fn toml(&self) -> String {
        let c = &self.config;
        let mut out = String::from(
            "# Proposed syntax. Sample values, not a market fact.\nschema_version = 1\n\n\
             [project]\nname = \"btc_microstructure\"\n\n[input]\n",
        );
        for (on, line) in self.inputs.iter().zip([
            "trades = \"data/trades.parquet\"",
            "depth = \"data/depth.parquet\"\ndepth_updates = \"absolute\"",
            "# liquidations: no input key is proposed yet",
        ]) {
            if *on {
                out += line;
                out += "\n";
            }
        }
        out += &format!(
            "\n[instrument]\nid = \"example.perpetual.linear.BTC-USDT\"\ntype = \"perpetual\"\n\
             contract = \"linear\"\nbase_asset = \"BTC\"\nquote_asset = \"USDT\"\n\
             quantity_unit = \"base\"\ntick_size = \"0.1\"\nlot_size = \"0.001\"\n\n\
             [representation]\nprice = \"{}\"\n",
            PRICE[c.price]
        );
        if c.price == 1 {
            out += "price_scale = 1\n";
        }
        out += &format!("quantity = \"{}\"\n", QUANTITY[c.quantity]);
        if c.quantity == 1 {
            out += "quantity_scale = 3\n";
        }
        // Incremental depth needs sequence metadata to detect gaps.
        out += "timestamp = \"unix_ns_i64\"\nmetadata = \"sequence\"\nlayout = \"columnar\"\n";
        // The schema offers a book only when there is depth to build it from.
        if self.stages[5] && self.inputs[1] {
            out += &format!("\n[order_book]\nimplementation = \"{}\"\n", BOOK[c.book]);
            if c.book == 1 {
                out += "capacity = 65536\n";
            }
        }
        out += &format!(
            "\n[execution]\nmode = \"offline\"\nscheduler = \"{}\"\nworkers = {}\n\n\
             [execution.resources]\nmemory_budget_bytes = {}\nbatch_size = {}\n\n\
             [sampling.bars]\nkind = \"{}\"\n",
            if self.scheduler_sequential {
                "sequential"
            } else {
                "cost_aware"
            },
            c.workers,
            u64::from(c.memory_gib) << 30,
            c.batch,
            SAMPLING[c.sampling],
        );
        out += match c.sampling {
            0 => "every = \"1s\"\n",
            1 => "threshold = \"100000\"\n",
            _ => "threshold = \"80\"\nquote_depth = 1\n",
        };
        for (f, _) in FEATURES.iter().zip(c.features).filter(|(_, on)| *on) {
            out += &format!(
                "\n[features.{}]\nkind = \"{}\"\nsampling = \"bars\"\n",
                f.id, f.kind
            );
            for (key, value) in f.extra {
                out += &format!("{key} = {value}\n");
            }
        }
        out += &format!(
            "\n[output]\nformat = \"parquet\"\ncompression = \"{}\"\n",
            COMPRESSION[c.compression]
        );
        out
    }
}
