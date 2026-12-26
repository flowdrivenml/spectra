#!/usr/bin/env python3
"""Download original exchange archives through FinThesis. Python 3.11+.

Run with "list" to see presets, or "--help" for options. Only "download"
fetches archive files. All streams in one invocation use the same UTC window.
No normalization, order book reconstruction, merging or format conversion.
FinThesis uses your production registry by default. Supply --testing for an
initialized test registry. The optional JSON index stores raw_root and each
file under selection.archives with a relative_path, request and SHA-256.
"""

from __future__ import annotations

import argparse
import calendar
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
import tomllib
from collections import Counter
from datetime import date, timedelta
from pathlib import Path

# Each profile specifies exchanges, base assets, markets and feeds.
BOOKS = "bybit,bitget,okx,gateio"
ALL = BOOKS + ",binance"
PRESETS = {
    "bybit": ("bybit", "BTC", "perp", "both"),
    "eth": ("bybit", "ETH", "perp", "both"),
    "sol": ("bybit", "SOL", "perp", "both"),
    "trades": ("bybit", "BTC", "perp", "trades"),
    "depth": ("bybit", "BTC", "perp", "depth"),
    "spot": ("bybit", "BTC", "spot", "both"),
    "spot-perp": ("bybit", "BTC", "spot,perp", "both"),
    "btc-eth": ("bybit", "BTC,ETH", "perp", "both"),
    "basket": ("bybit", "BTC,ETH,SOL", "perp", "both"),
    "liquidity": ("bybit", "BTC,SOL,DOGE,LINK", "perp", "both"),
    "pair": ("bybit,bitget", "BTC", "perp", "both"),
    "cross": ("bybit,bitget,okx", "BTC", "perp", "both"),
    "cross-spot": ("bybit,bitget,okx", "BTC", "spot", "both"),
    "cross-spot-perp": ("bybit,bitget,okx", "BTC", "spot,perp", "both"),
    "all-trades": (ALL, "BTC", "perp", "trades"),
    "all-depth": (BOOKS, "BTC", "perp", "depth"),
    "mixed": (ALL, "BTC", "perp", "available"),
    "grid": ("bybit,bitget,okx", "BTC,ETH,SOL", "spot,perp", "both"),
}
FEEDS = {"trades": ("trades",), "depth": ("order_book_l2",), "both": ("trades", "order_book_l2")}
RECIPE_DIR = Path("data/.config/workflows/data_engineering/acquisition")


def parse_args(argv=None):
    p = argparse.ArgumentParser(
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""list     show acquisition presets
show     print the exact TOML without invoking ft or changing files
check    save a managed recipe and validate it with the installed ft (offline)
map      discover available archives via ft without downloading them
download fetch or reuse raw archives and report per-stream coverage

Example: python3 spectra_acquire.py map cross --period 1m --end 2026-11-01
Use FINTHESIS_PROJECT_ROOT or --root if outside the FinThesis checkout.
Requires an installed ft CLI and an initialized registry for map/download.
--start overrides --period. See README.md beside this script.
'available' requests both feeds except for Binance, which gets trades only.
Exchanges may return whole files larger than your window. L2 can be large.
Exit 3 means missing or incomplete nominal archive coverage. Inspect stderr.""",
    )
    p.add_argument("action", choices=("list", "show", "check", "map", "download"))
    p.add_argument("preset", choices=PRESETS, nargs="?", default="bybit")
    p.add_argument(
        "--period",
        choices=("1d", "1w", "1m", "3m"),
        help="default 1w; m means calendar months",
    )
    p.add_argument("--start", type=date.fromisoformat, help="inclusive UTC date")
    p.add_argument(
        "--end",
        type=date.fromisoformat,
        default=date(2026, 10, 1),
        help="exclusive UTC date, fixed default 2026-10-01",
    )
    p.add_argument("--venues", help="comma-separated subset of " + ALL)
    p.add_argument("--assets", help="base assets, e.g. BTC,ETH,SOL (quoted in USDT)")
    p.add_argument("--markets", help="spot, perp or spot,perp")
    p.add_argument("--feeds", choices=(*FEEDS, "available"))
    p.add_argument(
        "--gate-depth",
        choices=("incremental", "snapshot"),
        default="incremental",
        help="Gate.io L2 archive feed (default incremental)",
    )
    p.add_argument("--root", type=Path, help="FinThesis checkout")
    p.add_argument("--ft", default="ft", help="FinThesis CLI executable")
    p.add_argument("--testing", action="store_true", help="use the testing registry")
    p.add_argument("--refresh", action="store_true", help="refresh discovery on map/download")
    p.add_argument(
        "--index", type=Path, help="write a new local JSON index after a complete download"
    )
    a = p.parse_args(argv)
    if a.index and a.action != "download":
        p.error("--index is only available for download")
    if a.refresh and a.action not in ("map", "download"):
        p.error("--refresh is only available for map or download")
    return a


def window(a):
    end = a.end
    if a.start:
        start = a.start
    elif a.period in (None, "1w", "1d"):
        start = end - timedelta(days=1 if a.period == "1d" else 7)
    else:
        year, month = divmod(end.year * 12 + end.month - 1 - int(a.period[0]), 12)
        start = date(year, month + 1, min(end.day, calendar.monthrange(year, month + 1)[1]))
    if start >= end:
        raise ValueError("--start must precede --end")
    return start, end


def items(value, allowed=None):
    parts = list(dict.fromkeys(x.strip() for x in value.split(",")))
    for part in parts:
        if allowed is not None and part not in allowed:
            raise ValueError(f"Unknown choice {part!r}. Allowed: {', '.join(allowed)}")
        if allowed is None and not re.fullmatch(r"[A-Z0-9]{1,24}", part):
            raise ValueError(f"Invalid base asset {part!r}")
    return parts


def recipe(a):
    venues, assets, markets, default_feeds = PRESETS[a.preset]
    start, end = window(a)
    lines = [
        "version = 1",
        "",
        "[interval]",
        f"start = {start}T00:00:00Z",
        f"end = {end}T00:00:00Z",
    ]
    for venue in items(venues if a.venues is None else a.venues, ALL.split(",")):
        feeds = a.feeds or default_feeds
        if feeds == "available":
            feeds = "trades" if venue == "binance" else "both"
        if venue == "binance" and feeds != "trades":
            raise ValueError(
                "Binance historical acquisition supports trades only. "
                "Use --feeds trades or --feeds available."
            )
        for asset in items((assets if a.assets is None else a.assets).upper()):
            for market in items(markets if a.markets is None else a.markets, ["spot", "perp"]):
                spot = market == "spot"
                kind = "family" if venue == "okx" and not spot else "instrument"
                sep = {"okx": "-", "gateio": "_", "bitget": "/" if spot else ""}.get(venue, "")
                symbol = asset + sep + "USDT"
                instrument, category = ("spot", "spot") if spot else ("perpetual", "linear")
                for feed in FEEDS[feeds]:
                    lines.extend(
                        [
                            "",
                            "[[requests]]",
                            f'exchange = "{venue}"',
                            f'instrument_type = "{instrument}"',
                            f'market_category = "{category}"',
                            f'data_type = "{feed}"',
                            f'scope = {{ kind = "{kind}", identifier = "{symbol}" }}',
                        ]
                    )
                    # Incremental is FinThesis' default, so only the other feed is written.
                    if venue == "gateio" and feed == "order_book_l2" and a.gate_depth == "snapshot":
                        lines.append('source_options = { feed = "snapshot" }')
    return "\n".join(lines) + "\n"


def notes(a):
    """Say what a request leaves out or overrides."""
    venues, _, _, default_feeds = PRESETS[a.preset]
    feeds = a.feeds or default_feeds
    if feeds == "available" and "binance" in items(
        venues if a.venues is None else a.venues, ALL.split(",")
    ):
        yield "binance: trades only, FinThesis has no Binance historical L2 adapter."
    if a.start and a.period:
        yield "--start given: --period is ignored."


def invoke(cmd, *args):
    """Stream ft diagnostics and keep the JSON result separate."""
    started = time.monotonic()
    with subprocess.Popen([*cmd, *args], stdout=subprocess.PIPE) as process:
        while True:
            try:
                raw, _ = process.communicate(timeout=30)
                break
            except subprocess.TimeoutExpired:
                print(
                    f"ft {' '.join(args[:2])} running, {time.monotonic() - started:.0f}s elapsed",
                    file=sys.stderr,
                    flush=True,
                )
            except KeyboardInterrupt:
                process.terminate()
                raise
    if process.returncode:
        if raw:
            try:
                error = json.loads(raw)
            except ValueError:
                error = {}
            if isinstance(error, dict) and error.get("report"):
                print("FinThesis report:", error["report"], file=sys.stderr)
                if error.get("archive_outcomes"):
                    print("Archive outcomes:", error["archive_outcomes"], file=sys.stderr)
                for row in error.get("requests", []):
                    if row.get("error"):
                        print(row.get("request"), row["error"], file=sys.stderr)
            elif isinstance(error, dict) and isinstance(error.get("error"), dict):
                message = str(error["error"].get("message", error["error"]))
                print("FinThesis:", message, file=sys.stderr)
                if "SQLite" in message:
                    print(
                        "Is the registry initialized? Run: ft database migrate "
                        "--production (or --testing)",
                        file=sys.stderr,
                    )
            else:
                print(raw.decode(errors="replace")[-1500:], file=sys.stderr)
        raise SystemExit(process.returncode if process.returncode > 0 else 130)
    return json.loads(raw)


def identity(r):
    return (
        r["exchange"],
        r["instrument_type"],
        r["market_category"],
        r["scope"]["kind"],
        r["scope"]["identifier"],
        r["data_type"],
    )


def check_routes(requests, capabilities):
    supported = {
        (r["exchange"], r["instrument_type"], r["market_category"], r["scope"], r["data_type"])
        for r in capabilities
    }
    for r in requests:
        v, instrument, category, kind, _, feed = identity(r)
        if (v, instrument, category, kind, feed) not in supported:
            raise ValueError(f"Installed ft cannot acquire {identity(r)}")


def install_recipe(root, content):
    digest = hashlib.sha256(content.encode()).hexdigest()[:12]
    path = root / RECIPE_DIR / f"spectra_raw_{digest}.toml"
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        with path.open("x", encoding="utf-8") as dest:
            dest.write(content)
    except FileExistsError:
        if path.is_symlink() or path.read_bytes() != content.encode():
            raise ValueError(f"Refusing to overwrite existing recipe {path}")
    return path


def check_report(report, requests, download):
    print("FinThesis report:", report.get("report", "unknown"))
    files = report.get("selection", {}).get("archives", [])
    counts = Counter(identity(f["request"]) for f in files)
    expected = Counter(identity(r) for r in requests)
    received = Counter(identity(row["request"]) for row in report["requests"])
    ok = report["status"] == "complete" and expected == received
    if download:
        fc = report["file_counts"]
        print(f"Files: {fc['completed']} downloaded, {fc['reused']} reused")
        ok &= not (fc["failed"] or fc["cancelled"])
        ok &= set(counts) == set(expected)
    for row in report["requests"]:
        key = identity(row["request"])
        found = row.get("archives_found", 0)
        coverage = row.get("archive_interval_coverage", "unknown")
        good = (
            row["status"] == "complete"
            and found > 0
            and coverage.startswith("nominal intervals span request")
            and (not download or counts[key] > 0)
        )
        ok &= good
        status = "OK" if good else "CHECK"
        print(
            f"{status:5} {key[0]:8} {key[4]:14} {key[1]:10} {key[5]:14} "
            f"discovered={found}" + (f" selected={counts[key]}" if download else "")
        )
        if not good:
            print("     ", row.get("error", coverage))
    if not ok:
        print(
            "Incomplete, empty or unconfirmed archive selection. Inspect the retained report.",
            file=sys.stderr,
        )
        raise SystemExit(3)
    print("Nominal archive coverage only. Event completeness and book continuity are unchecked.")


def main(argv=None):
    a = parse_args(argv)
    if a.action == "list":
        for name, (venues, assets, markets, feeds) in PRESETS.items():
            print(f"{name:12} {venues:34} {assets:15} {markets:10} {feeds}")
        return
    content = recipe(a)
    for note in notes(a):
        print("Note:", note, file=sys.stderr)
    if a.action == "show":
        print(content, end="")
        return
    if a.index:
        if os.path.lexists(a.index):
            raise ValueError(f"Index already exists: {a.index}. Choose a new path.")

    cmd = [a.ft, "--json"]
    if a.root:
        cmd.extend(["--project-root", str(a.root.expanduser().resolve())])
    if shutil.which(a.ft) is None:
        raise ValueError(
            f"FinThesis CLI {a.ft!r} not found. Install FinThesis (see README.md), "
            "add ~/.local/bin to PATH or pass --ft."
        )
    config = invoke(cmd, "config", "show")
    root = Path(config["project_root"])
    raw = Path(config["settings"]["storage"]["resolved_data_root"]) / "raw"
    requests = tomllib.loads(content)["requests"]
    check_routes(requests, invoke(cmd, "acquisition", "sources")["capabilities"])
    path = install_recipe(root, content)
    validation = invoke(cmd, "acquisition", "validate", path.stem)
    if not validation["valid"] or validation["request_count"] != len(requests):
        raise ValueError("FinThesis did not validate all requested streams")
    start, end = window(a)
    print(f"{a.preset}: {len(requests)} streams, UTC [{start}, {end})")
    print("Recipe:", path)
    print("Raw root:", raw, flush=True)
    if a.action == "check":
        print("Validated locally. Provider availability has not been checked.")
        return
    if path.read_text(encoding="utf-8") != content:
        raise ValueError(f"Managed recipe changed: {path}")
    env = "--testing" if a.testing else "--production"
    flags = ["--refresh"] if a.refresh else []
    print(f"FinThesis {a.action} in {env[2:]} ...", file=sys.stderr, flush=True)
    report = invoke(cmd, "acquisition", a.action, path.stem, env, *flags)
    expected_hash = hashlib.sha256(content.encode()).hexdigest()
    if report.get("submitted_sha256", expected_hash) != expected_hash:
        raise ValueError("FinThesis ran a different recipe. Inspect the retained report.")
    check_report(report, requests, a.action == "download")
    if a.index:
        data = {
            "schema": "spectra-raw-index-v1",
            "raw_root": str(raw),
            "environment": env[2:],
            "preset": a.preset,
            "interval": {"start": f"{start}T00:00:00Z", "end": f"{end}T00:00:00Z"},
            "recipe_path": str(path),
            "recipe": content,
            "run_id": report["run_id"],
            "coverage": "nominal archive intervals only",
            "verification": "archive level only; events and book continuity unchecked",
            "requests": report["requests"],
            "selection": report["selection"],
        }
        a.index.parent.mkdir(parents=True, exist_ok=True)
        with a.index.open("x", encoding="utf-8") as dest:
            json.dump(data, dest, indent=2)
            dest.write("\n")
        print("Local index:", a.index)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        raise SystemExit(130)
    except (OSError, ValueError, OverflowError, KeyError, TypeError) as exc:
        print(f"Acquisition error: {exc}", file=sys.stderr)
        raise SystemExit(2)
