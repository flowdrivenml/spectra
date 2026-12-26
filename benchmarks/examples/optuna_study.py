"""Optional Optuna search over an implementation and its buffer size.

    uv run --project benchmarks/python --extra optuna python benchmarks/examples/optuna_study.py
"""

from spectra_bench import Study

results = (
    Study("merge-tuning")
    .suite("merge.head_selection")
    .implementations(["binary_heap", "linear_scan"])
    .parameter("streams", 8)
    .parameter("output_capacity", [0, 4000, 8000])
    .repetitions(3)
    .optimize(objective="ns_per_event", trials=8)
)
print(results.best)
