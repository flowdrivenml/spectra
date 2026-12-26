use std::cell::RefCell;

use crate::Stage;

/// The measurements of one worker.
#[derive(Debug, Default)]
pub struct Recorder(RefCell<Vec<Stage>>);

/// Ends when dropped.
#[derive(Debug)]
pub struct Scope<'a> {
    recorder: &'a Recorder,
    name: &'static str,
    #[cfg(feature = "measure-time")]
    start: std::time::Instant,
    #[cfg(feature = "measure-allocations")]
    allocations: u64,
}

impl Recorder {
    pub fn scope(&self, name: &'static str) -> Scope<'_> {
        Scope {
            recorder: self,
            name,
            #[cfg(feature = "measure-allocations")]
            allocations: crate::allocator::count(),
            #[cfg(feature = "measure-time")]
            start: std::time::Instant::now(),
        }
    }

    /// Stages in the order first completed.
    pub fn stages(&self) -> Vec<Stage> {
        self.0.borrow().clone()
    }
}

impl Drop for Scope<'_> {
    fn drop(&mut self) {
        #[cfg(feature = "measure-time")]
        let nanoseconds = Some(u64::try_from(self.start.elapsed().as_nanos()).unwrap_or(u64::MAX));
        #[cfg(not(feature = "measure-time"))]
        let nanoseconds = None;
        #[cfg(feature = "measure-allocations")]
        let allocations = Some(crate::allocator::count() - self.allocations);
        #[cfg(not(feature = "measure-allocations"))]
        let allocations = None;

        let mut stages = self.recorder.0.borrow_mut();
        match stages.iter_mut().find(|stage| stage.name == self.name) {
            Some(stage) => {
                stage.entries += 1;
                stage.nanoseconds = stage.nanoseconds.zip(nanoseconds).map(|(a, b)| a + b);
                stage.allocations = stage.allocations.zip(allocations).map(|(a, b)| a + b);
            }
            None => stages.push(Stage {
                name: self.name,
                entries: 1,
                nanoseconds,
                allocations,
            }),
        }
    }
}
