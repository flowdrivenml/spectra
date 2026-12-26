"""Parameter spaces: fixed values, lists, ranges, conditions and exclusions.

A space maps a name to one of:

    8                                    a fixed value
    [2, 4, 8]                            explicit values
    {"low": 1, "high": 9, "step": 2}     integers or floats
    {"low": 1, "high": 1024, "count": 6, "log": True}
    {"values": [1, 2], "when": {"activity": "uneven"}}
"""

from __future__ import annotations

import math
import random


class ParameterError(ValueError):
    pass


def values(name: str, spec: object) -> list:
    if isinstance(spec, list):
        if not spec:
            raise ParameterError(f"{name}: empty list of values")
        return spec
    if not isinstance(spec, dict):
        return [spec]
    if "values" in spec:
        return values(name, spec["values"])
    try:
        low, high = spec["low"], spec["high"]
    except KeyError as missing:
        raise ParameterError(f"{name}: a range needs low and high") from missing
    if high < low:
        raise ParameterError(f"{name}: high is below low")
    integral = isinstance(low, int) and isinstance(high, int)
    if spec.get("log") or "count" in spec:
        count = spec.get("count", 0)
        if count < 2 or (spec.get("log") and low <= 0):
            raise ParameterError(f"{name}: needs count >= 2, and low > 0 when log")
        if spec.get("log"):
            ratio = math.log(high / low)
            points = [low * math.exp(ratio * i / (count - 1)) for i in range(count)]
        else:
            points = [low + (high - low) * i / (count - 1) for i in range(count)]
        if integral:
            points = [round(point) for point in points]
        return list(dict.fromkeys(points))
    step = spec.get("step", 1 if integral else None)
    if step is None or step <= 0:
        raise ParameterError(f"{name}: a float range needs a positive step or a count")
    steps = int((high - low) / step + 1e-9)
    return [low + step * i for i in range(steps + 1)]


def _matches(configuration: dict, condition: dict) -> bool:
    return all(configuration.get(name) == wanted for name, wanted in condition.items())


def grid(space: dict, exclude: list[dict] = ()) -> list[dict]:
    """Every valid combination. A conditional parameter whose condition fails is
    left out, so it takes the runner's default."""
    conditions = {
        name: spec["when"]
        for name, spec in space.items()
        if isinstance(spec, dict) and "when" in spec
    }
    names = sorted(space, key=lambda name: (name in conditions, name))
    configurations: list[dict] = [{}]
    for name in names:
        expanded = []
        for configuration in configurations:
            if name in conditions and not _matches(configuration, conditions[name]):
                expanded.append(configuration)
                continue
            expanded += [{**configuration, name: value} for value in values(name, space[name])]
        configurations = expanded
    return [c for c in configurations if not any(_matches(c, rule) for rule in exclude)]


def sample(space: dict, count: int, seed: int, exclude: list[dict] = ()) -> list[dict]:
    """Up to `count` distinct valid combinations, reproducible from `seed`."""
    everything = grid(space, exclude)
    return random.Random(seed).sample(everything, min(count, len(everything)))


__all__ = ["ParameterError", "grid", "sample", "values"]
