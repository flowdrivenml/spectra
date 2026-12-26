"""Offline tests: ft and the providers are faked, nothing is downloaded.

python3 -m unittest discover -s scripts/acquisition/tests
"""

import contextlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import tomllib
import unittest
from datetime import date
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import spectra_acquire as acq  # noqa: E402


def args(*argv):
    return acq.parse_args(list(argv))


def requests(*argv):
    return tomllib.loads(acq.recipe(args("show", *argv)))["requests"]


class Windows(unittest.TestCase):
    def span(self, *argv):
        return acq.window(args("show", "bybit", *argv))

    def test_periods_end_at_the_fixed_date(self):
        end = date(2026, 10, 1)
        self.assertEqual(self.span(), (date(2026, 9, 24), end))
        self.assertEqual(self.span("--period", "1d"), (date(2026, 9, 30), end))
        self.assertEqual(self.span("--period", "1w"), (date(2026, 9, 24), end))
        self.assertEqual(self.span("--period", "1m"), (date(2026, 9, 1), end))
        self.assertEqual(self.span("--period", "3m"), (date(2026, 7, 1), end))

    def test_calendar_months_clamp_and_respect_leap_years(self):
        cases = {
            ("2024-03-31", "1m"): date(2024, 2, 29),
            ("2025-03-31", "1m"): date(2025, 2, 28),
            ("2026-01-15", "1m"): date(2025, 12, 15),
            ("2026-05-31", "3m"): date(2026, 2, 28),
        }
        for (end, period), start in cases.items():
            self.assertEqual(self.span("--period", period, "--end", end)[0], start)

    def test_custom_interval(self):
        a = ("--start", "2026-01-02", "--end", "2026-01-05")
        self.assertEqual(self.span(*a), (date(2026, 1, 2), date(2026, 1, 5)))
        self.assertEqual(self.span("--period", "3m", *a)[0], date(2026, 1, 2))

    def test_empty_interval_is_rejected(self):
        with self.assertRaises(ValueError):
            self.span("--start", "2026-10-01")


class Recipes(unittest.TestCase):
    def test_every_preset_and_period_is_valid_toml_without_duplicates(self):
        for name in acq.PRESETS:
            for period in ("1d", "1w", "1m", "3m"):
                found = [acq.identity(r) for r in requests(name, "--period", period)]
                self.assertTrue(found, name)
                self.assertEqual(len(found), len(set(found)), name)

    def test_provider_identifiers(self):
        ids = {
            (r["exchange"], r["market_category"]): (r["scope"]["kind"], r["scope"]["identifier"])
            for r in requests("mixed", "--markets", "spot,perp")
        }
        self.assertEqual(ids["bybit", "linear"], ("instrument", "BTCUSDT"))
        self.assertEqual(ids["bitget", "linear"], ("instrument", "BTCUSDT"))
        self.assertEqual(ids["bitget", "spot"], ("instrument", "BTC/USDT"))
        self.assertEqual(ids["okx", "linear"], ("family", "BTC-USDT"))
        self.assertEqual(ids["okx", "spot"], ("instrument", "BTC-USDT"))
        self.assertEqual(ids["gateio", "linear"], ("instrument", "BTC_USDT"))

    def test_duplicates_in_overrides_collapse(self):
        found = requests("bybit", "--venues", "bybit,bybit", "--assets", "btc,BTC")
        self.assertEqual(len(found), 2)

    def test_binance_depth_is_never_dropped_silently(self):
        for argv in (("depth", "--venues", "binance"), ("mixed", "--feeds", "both")):
            with self.assertRaisesRegex(ValueError, "trades only"):
                requests(*argv)
        self.assertTrue(list(acq.notes(args("show", "mixed"))))
        self.assertFalse(list(acq.notes(args("show", "bybit"))))

    def test_unknown_and_empty_choices_are_rejected(self):
        for argv in (("--venues", "kraken"), ("--venues", ""), ("--assets", "BTC-USDT"),
                     ("--markets", "option")):
            with self.assertRaises(ValueError, msg=argv):
                requests("bybit", *argv)

    def test_gate_depth_snapshot(self):
        found = requests("all-depth", "--gate-depth", "snapshot")
        options = {r["exchange"]: r.get("source_options") for r in found}
        self.assertEqual(options["gateio"], {"feed": "snapshot"})
        self.assertIsNone(options["bybit"])


class Run(unittest.TestCase):
    """main() against a fake ft."""

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.calls = []
        self.change = lambda report: None

    def ft(self, cmd, *a):
        self.calls.append([*cmd, *a])
        if a == ("config", "show"):
            storage = {"resolved_data_root": str(self.root / "data")}
            return {"project_root": str(self.root), "settings": {"storage": storage}}
        if a == ("acquisition", "sources"):
            keys = ("exchange", "instrument_type", "market_category", "scope", "data_type")
            found = set()
            for r in requests("grid") + requests("mixed", "--markets", "spot,perp"):
                v, i, c, kind, _, feed = acq.identity(r)
                found.add((v, i, c, kind, feed))
            return {"capabilities": [dict(zip(keys, row)) for row in found]}
        recipe = (self.root / acq.RECIPE_DIR / f"{a[2]}.toml").read_text()
        wanted = tomllib.loads(recipe)["requests"]
        if a[1] == "validate":
            return {"valid": True, "request_count": len(wanted)}
        rows = [
            {"request": r, "status": "complete", "archives_found": 1,
             "archive_interval_coverage": "nominal intervals span request; content coverage unknown"}
            for r in wanted
        ]
        report = {"status": "complete", "run_id": "run-1", "report": "report.json", "requests": rows}
        if a[1] == "download":
            report["file_counts"] = {"completed": 0, "reused": len(wanted), "failed": 0, "cancelled": 0}
            report["selection"] = {"archives": [
                {"request": r, "relative_path": f"raw/{n}", "sha256": "0" * 64}
                for n, r in enumerate(wanted)
            ]}
        self.change(report)
        return report

    def run_main(self, *argv):
        out = io.StringIO()
        with mock.patch.object(acq, "invoke", self.ft), mock.patch.object(
            acq.shutil, "which", return_value="ft"
        ), contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
            acq.main(list(argv))
        return out.getvalue()

    def test_cli_arguments_and_environment(self):
        self.run_main("map", "bybit", "--refresh", "--testing", "--root", str(self.root))
        last = self.calls[-1]
        self.assertEqual(last[:4], ["ft", "--json", "--project-root", str(self.root.resolve())])
        self.assertEqual(last[4:6], ["acquisition", "map"])
        self.assertEqual(last[-2:], ["--testing", "--refresh"])
        self.run_main("map", "bybit")
        self.assertEqual(self.calls[-1][-1], "--production")

    def test_check_never_contacts_providers(self):
        self.run_main("check", "cross")
        self.assertEqual([c[-3] for c in self.calls[-1:]], ["acquisition"])
        self.assertEqual(self.calls[-1][-2], "validate")

    def test_reused_download_writes_an_index_and_never_overwrites_it(self):
        index = self.root / "indexes" / "a.json"
        out = self.run_main("download", "bybit", "--index", str(index))
        self.assertIn("2 reused", out)
        data = json.loads(index.read_text())
        self.assertEqual(data["run_id"], "run-1")
        self.assertEqual(data["interval"]["end"], "2026-10-01T00:00:00Z")
        self.assertEqual(len(data["selection"]["archives"]), 2)
        self.assertEqual(data["raw_root"], str(self.root / "data" / "raw"))
        with self.assertRaisesRegex(ValueError, "already exists"):
            self.run_main("download", "bybit", "--index", str(index))

    def expect_incomplete(self, change):
        self.change = change
        index = self.root / "a.json"
        with self.assertRaises(SystemExit) as stop:
            self.run_main("download", "bybit", "--index", str(index))
        self.assertEqual(stop.exception.code, 3)
        self.assertFalse(index.exists())

    def test_empty_discovery(self):
        def change(r):
            r["requests"][0]["archives_found"] = 0
        self.expect_incomplete(change)

    def test_incomplete_coverage(self):
        def change(r):
            r["requests"][0]["archive_interval_coverage"] = "incomplete: gap"
        self.expect_incomplete(change)

    def test_failed_download(self):
        def change(r):
            r["file_counts"]["failed"] = 1
        self.expect_incomplete(change)

    def test_changed_managed_recipe_is_not_overwritten(self):
        path = acq.install_recipe(self.root, "a = 1\n")
        path.write_text("edited\n")
        with self.assertRaisesRegex(ValueError, "Refusing"):
            acq.install_recipe(self.root, "a = 1\n")

    def test_missing_ft(self):
        with self.assertRaisesRegex(ValueError, "not found"):
            acq.main(["check", "bybit", "--ft", "definitely-not-ft"])


class Launchers(unittest.TestCase):
    def test_every_launcher_shows_its_recipe(self):
        launchers = sorted(HERE.glob("scripts/[!_]*.sh"))
        self.assertEqual(len(launchers), 7)
        for path in launchers:
            self.assertTrue(os.access(path, os.X_OK), path)
            done = subprocess.run([path, "show", "--end", "2026-09-01"], capture_output=True, text=True)
            self.assertEqual(done.returncode, 0, done.stderr)
            self.assertIn("2026-09-01T00:00:00Z", done.stdout)
            tomllib.loads(done.stdout)


@unittest.skipUnless(shutil.which("ft"), "FinThesis CLI not installed")
class RealCli(unittest.TestCase):
    """Offline validation by the installed ft, in a minimal temporary project root."""

    def test_every_preset_validates(self):
        with tempfile.TemporaryDirectory() as root:
            for folder in ("forge", "engine"):
                (Path(root) / folder).mkdir()
            (Path(root) / "forge" / "pyproject.toml").touch()
            for name in acq.PRESETS:
                with contextlib.redirect_stdout(io.StringIO()) as out, contextlib.redirect_stderr(
                    io.StringIO()
                ):
                    acq.main(["check", name, "--root", root])
                self.assertIn("Validated locally", out.getvalue(), name)


if __name__ == "__main__":
    unittest.main()
