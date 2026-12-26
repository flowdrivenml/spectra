"""Orchestrate, store and compare Spectra benchmark trials.

All measured code runs in the Rust runner; Python never enters a measured loop.
"""

from .comparison import IncompatibleError
from .runner import Runner, RunnerError
from .storage import ResumeError, Store
from .study import Results, Study, StudyError

__all__ = [
    "IncompatibleError",
    "Results",
    "ResumeError",
    "Runner",
    "RunnerError",
    "Store",
    "Study",
    "StudyError",
]
