use crate::data::{self, CHURNING, COLUMNS, GAP, NEW, PERSISTENT, ROWS, SIZE, WITHDRAWN};
use crate::field::{self, Field, Replay, RowState, View};

fn field() -> Field {
    Field::compute(&data::stream(), 1, 64.0)
}

#[test]
fn the_stream_is_deterministic() {
    assert_eq!(data::stream(), data::stream());
    assert_eq!((data::stream().len(), field().rows), (COLUMNS, ROWS));
}

#[test]
fn identical_final_quantities_keep_different_histories() {
    let f = field();
    let last = COLUMNS - 1;
    let at = |row| {
        let (cell, age) = f.cell(last, row).unwrap();
        (*cell, age)
    };
    let (persistent, new, churn) = (at(PERSISTENT), at(NEW), at(CHURNING));
    for (cell, _) in [persistent, new, churn] {
        assert_eq!(cell.displayed, SIZE);
    }
    assert!(persistent.0.memory > 3.0 * new.0.memory);
    assert!(persistent.1 > new.1);
    assert!(churn.0.turnover > 10.0 * persistent.0.turnover);
    assert!(new.0.turnover < 1.0);
}

#[test]
fn empty_and_unobserved_levels_differ() {
    let f = field();
    let (empty, _) = f.cell(COLUMNS - 1, WITHDRAWN).unwrap();
    assert_eq!(empty.flags & (field::GAP | field::OUTSIDE), 0);
    assert_eq!(empty.displayed, 0.0);
    assert!(empty.memory > 0.0);

    let (gap, age) = f.cell(GAP.start, PERSISTENT).unwrap();
    assert_ne!(gap.flags & field::GAP, 0);
    assert_eq!(age, 0);
    // Memory is held across the gap, not pulled toward zero.
    let (before, _) = f.cell(GAP.start - 1, PERSISTENT).unwrap();
    assert_eq!(gap.memory, before.memory);

    assert!(f.cells.iter().any(|c| c.flags & field::OUTSIDE != 0));
}

#[test]
fn a_prefix_gives_the_same_values_as_the_full_stream() {
    let stream = data::stream();
    let full = Field::compute(&stream, 2, 32.0);
    let prefix = Field::compute(&stream[..300].to_vec(), 2, 32.0);
    assert_eq!(prefix.cells, full.cells[..300 * full.rows]);
}

#[test]
fn a_restored_checkpoint_continues_exactly() {
    let alpha = (-1.0f32 / 16.0).exp2();
    let input =
        |k: u32| (!k.is_multiple_of(7)).then_some(((k * 31 % 11) as f32, k.is_multiple_of(3)));
    let mut direct = RowState::default();
    let mut checkpoint = direct;
    for k in 0..200 {
        if k == 100 {
            checkpoint = direct;
        }
        direct.step(input(k), alpha);
    }
    for k in 100..200 {
        checkpoint.step(input(k), alpha);
    }
    assert_eq!(checkpoint, direct);
}

#[test]
fn aggregation_never_reports_a_partial_sum() {
    let stream = data::stream();
    let fine = Field::compute(&stream, 1, 64.0);
    let coarse = Field::compute(&stream, 4, 64.0);
    for column in [0, 100, 511] {
        for row in 0..coarse.rows {
            let parts: Vec<_> = (0..4)
                .map(|i| *fine.cell(column, row * 4 + i).unwrap().0)
                .collect();
            let (cell, _) = coarse.cell(column, row).unwrap();
            if parts.iter().any(|c| c.flags & field::OUTSIDE != 0) {
                assert_ne!(cell.flags & field::OUTSIDE, 0);
            } else {
                assert_eq!(cell.displayed, parts.iter().map(|c| c.displayed).sum());
            }
        }
    }
}

#[test]
fn zoom_keeps_the_point_under_the_pointer() {
    let mut view = View::all(&field());
    let before = view.data(0.25, 0.75);
    view.zoom(0.25, 0.75, 0.5);
    assert_eq!(view.data(0.25, 0.75), before);
    view.pan(0.1, 0.0);
    assert!(view.data(0.25, 0.75).0 < before.0);
}

#[test]
fn replay_pacing_changes_only_the_cursor() {
    let mut replay = Replay::at(0, COLUMNS);
    replay.advance(1.0);
    assert_eq!(replay.cursor(), 0, "paused");
    replay.playing = true;
    replay.advance(1.0);
    assert_eq!(replay.cursor(), 30);
    replay.speed = 1e9;
    replay.advance(1.0);
    assert_eq!((replay.cursor(), replay.playing), (COLUMNS - 1, false));
    replay.step(-1);
    assert_eq!(replay.cursor(), COLUMNS - 2);
    replay.step(-1_000_000);
    assert_eq!(replay.cursor(), 0);
}
