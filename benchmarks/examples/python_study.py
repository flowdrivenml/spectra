"""A study from Python. Run from the repository root:

    uv run --project benchmarks/python python benchmarks/examples/python_study.py
"""

import polars as pl

from spectra_bench import Study

study = (
    Study("merge-strategies")
    .suite("merge.head_selection")
    .implementations(["binary_heap", "linear_scan"])
    .workload("merge.uniform.v1")
    .parameter("streams", [2, 8, 32])
    .repetitions(5)
    .seed(42)
)

results = study.run()
print(results.compare(baseline="binary_heap"))
print(
    results.to_polars()
    .filter(pl.col("status") == "verified")
    .group_by(["implementation", "streams"])
    .agg(pl.col("ns_per_event").median())
    .sort(["streams", "implementation"])
)
print(results.export("bench-results/merge-strategies.json"))
