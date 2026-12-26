"""Statistics over independent trials and the rules for comparing them.

One observation is one process: the median of that trial's samples. Samples
inside a process are not independent repetitions.
"""

from __future__ import annotations

import json
import random
import statistics

METRICS = {
    "ns_per_event": "minimize",
    "ns_per_operation": "minimize",
    "events_per_second": "maximize",
    "bytes_per_second": "maximize",
}
# What two measurements must share to be compared. Source revision may differ.
IDENTITY = (
    "suite",
    "contract",
    "policy",
    "workload",
    "input_sha256",
    "parameters",
    "measurement",
    "machine",
    "build",
)


class IncompatibleError(Exception):
    """The two sets of measurements answer different questions."""


def metrics(record: dict) -> dict:
    """Derived values of one verified trial; empty otherwise, never zeros."""
    measurement = record.get("measurement")
    if record.get("status") != "verified" or not measurement:
        return {}
    elapsed = statistics.median(measurement["samples_ns"])
    work = record["work"]
    result = {"median_ns": elapsed}
    for name, key in (("event", "events"), ("operation", "operations")):
        if work[key]:
            result[f"ns_per_{name}"] = elapsed / work[key]
    if elapsed:
        result["events_per_second"] = work["events"] * 1e9 / elapsed
        result["bytes_per_second"] = work["bytes"] * 1e9 / elapsed
    for key in ("cpu_ns", "peak_rss_bytes", "allocations", "allocated_bytes"):
        result[key] = measurement[key].get("value")
    return result


def describe(values: list[float]) -> dict:
    quartiles = (
        statistics.quantiles(values, n=4, method="inclusive") if len(values) > 1 else None
    )
    return {
        "samples": len(values),
        "mean": statistics.fmean(values),
        "median": statistics.median(values),
        "min": min(values),
        "max": max(values),
        "stdev": statistics.stdev(values) if len(values) > 1 else None,
        "iqr": quartiles[2] - quartiles[0] if quartiles else None,
    }


def bootstrap(ratios: list[float], seed: int = 0, resamples: int = 4000) -> tuple[float, float]:
    """Percentile 95% interval of the median of paired ratios."""
    generator = random.Random(seed)
    medians = sorted(
        statistics.median(generator.choices(ratios, k=len(ratios))) for _ in range(resamples)
    )
    return medians[int(0.025 * resamples)], medians[int(0.975 * resamples) - 1]


def judge(
    baseline: dict[int, float], candidate: dict[int, float], direction: str, threshold: float
) -> dict:
    """Compare two sets of observations keyed by repetition.

    `speedup` above 1 favours the candidate. A verdict needs at least five
    matched repetitions, an interval excluding 1 and a change beyond
    `threshold`.
    """

    def speedup(base: float, value: float) -> float:
        return base / value if direction == "minimize" else value / base

    base, value = statistics.median(baseline.values()), statistics.median(candidate.values())
    result = {
        "speedup": speedup(base, value),
        "relative_difference": value / base - 1,
        "interval": None,
        "verdict": "inconclusive",
    }
    paired = sorted(baseline.keys() & candidate.keys())
    if len(paired) < 5:
        result["reason"] = f"{len(paired)} matched repetitions; 5 are needed"
        return result
    ratios = [speedup(baseline[i], candidate[i]) for i in paired]
    low, high = bootstrap(ratios)
    result["interval"] = [low, high]
    centre = statistics.median(ratios)
    if low > 1 and centre - 1 >= threshold:
        result["verdict"] = "improvement"
    elif high < 1 and 1 - centre >= threshold:
        result["verdict"] = "regression"
    elif low > 1 or high < 1:
        result["verdict"] = "below threshold"
    return result


def identity(record: dict) -> dict:
    build, machine = record["build"], record["environment"]
    return {
        "suite": record["suite"],
        "contract": record.get("contract"),
        "policy": record["verification"]["policy"],
        "workload": {k: record["workload"].get(k) for k in ("id", "generator_version")},
        "input_sha256": record["workload"]["input_sha256"],
        # Boundary, warmup, iterations and cache policy.
        "measurement": record.get("measurement_settings"),
        # Implementation parameters may differ between candidates.
        "parameters": {
            name: value
            for name, value in record["parameters"].items()
            if record["parameter_kinds"].get(name) != "implementation"
        },
        "machine": machine,
        "build": {
            key: build.get(key)
            for key in (
                "rustc",
                "profile",
                "opt_level",
                "target",
                "rustflags",
                "count_allocations",
                "bench_domains",
                "instrumentation",
            )
        },
    }


def check_comparable(expected: dict, actual: dict) -> None:
    differences = [key for key in IDENTITY if expected.get(key) != actual.get(key)]
    if differences:
        details = "; ".join(
            f"{key}: {json.dumps(expected.get(key))} != {json.dumps(actual.get(key))}"
            for key in differences
        )
        raise IncompatibleError(f"not comparable ({details})")
