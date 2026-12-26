"""Terminal and Markdown views of a study summary."""

from __future__ import annotations


def _number(value: float | None, digits: int = 1) -> str:
    return "-" if value is None else f"{value:,.{digits}f}"


def rows(summary: dict) -> list[list[str]]:
    groups = sorted(
        summary["groups"],
        key=lambda g: [(k, isinstance(v, str), v) for k, v in sorted(g["parameters"].items())],
    )
    # Only the parameters that differ between groups label the rows.
    varying = sorted(
        {k for g in groups for k, v in g["parameters"].items() if v != groups[0]["parameters"].get(k)}
    )
    table = []
    for group in groups:
        parameters = " ".join(f"{k}={group['parameters'].get(k)}" for k in varying) or "-"
        baseline = group.get("baseline", summary["baseline"])
        for name, entry in sorted(
            group["implementations"].items(), key=lambda item: item[0] != baseline
        ):
            comparison = entry.get("comparison") or {}
            interval = comparison.get("interval")
            table.append(
                [
                    parameters,
                    name,
                    _number((entry.get("statistics") or {}).get("median"), 2),
                    f"{_number(comparison.get('speedup'), 2)}x" if comparison else "-",
                    f"{interval[0]:.2f}..{interval[1]:.2f}" if interval else "-",
                    comparison.get("verdict", "baseline" if name == baseline else "-"),
                    "PASS" if entry["correct"] else "FAIL: " + ", ".join(entry["failures"]),
                ]
            )
    return table


def headers(summary: dict) -> list[str]:
    return ["parameters", "implementation", summary["metric"], "speedup", "95% interval",
            "verdict", "correctness"]


def text(summary: dict) -> str:
    table = [headers(summary), *rows(summary)]
    widths = [max(len(row[i]) for row in table) for i in range(len(table[0]))]
    lines = [
        f"Suite: {summary['suite']}   workload: {summary['workload'] or 'parameters only'}",
        "",
        *("  ".join(cell.ljust(w) for cell, w in zip(row, widths)).rstrip() for row in table),
    ]
    if summary["dirty"]:
        lines += ["", "Measured from a modified working tree."]
    return "\n".join(lines)


def markdown(summary: dict) -> str:
    def line(cells: list[str]) -> str:
        return "| " + " | ".join(cell.replace("|", "\\|") for cell in cells) + " |"

    table = [line(headers(summary)), line(["---"] * len(headers(summary)))]
    table += [line(row) for row in rows(summary)]
    note = "\nMeasured from a modified working tree.\n" if summary["dirty"] else ""
    return (
        f"# {summary['name']}\n\nSuite `{summary['suite']}`, workload "
        f"`{summary['workload']}`, study `{summary['study_id']}`.\n\n"
        + "\n".join(table)
        + "\n"
        + note
    )
