# Experimental market data

`spectra_acquire.py` downloads original historical exchange archives so that Spectra parsing, normalization, merging, features and benchmarks can be developed against real data.

[FinThesis](https://github.com/flowdrivenml/finthesis) does the acquisition: discovery, download, rate limits, retries, verification and storage. This script only writes a FinThesis acquisition recipe and calls `ft`. Nothing is normalized, merged or converted, and archive bytes are kept as the exchange published them.

All commands below run from the Spectra repository root.

## Requirements

- Python 3.11 or newer. No Python packages beyond the standard library.
- A FinThesis checkout with its `ft` CLI installed (FinThesis itself needs Python 3.12 or newer).
- Internet access for `map` and `download`.
- Disk space. Order book archives are large, above all over months and several venues.

## Installing FinThesis

The CLI-only installation is enough; Studio is not needed. It supports Ubuntu, Debian and macOS with Homebrew.

```sh
git clone https://github.com/flowdrivenml/finthesis.git
cd finthesis
./install.sh --minimal
```

`--dry-run` shows what the installer would do first. It installs `ft` under `~/.local/bin`; add that directory to `PATH` if needed. See the [FinThesis installation guide](https://flowdrivenml.github.io/finthesis/getting-started/installation/).

## Configuration

Tell the script where the checkout is, in one of two ways:

```sh
export FINTHESIS_PROJECT_ROOT=/path/to/finthesis
python3 scripts/acquisition/spectra_acquire.py check bybit --root /path/to/finthesis | cpout
```

`--ft /path/to/ft` selects a different executable.

FinThesis keeps separate production and testing registries. The production registry is the default and is set up by the installer. For the testing registry, initialize it once and add `--testing`:

```sh
ft database migrate --testing | cpout
```

## Quick start

One week of Bybit BTCUSDT perpetual trades and L2 order book updates:

```sh
python3 scripts/acquisition/spectra_acquire.py check bybit --period 1w | cpout
python3 scripts/acquisition/spectra_acquire.py map bybit --period 1w | cpout
python3 scripts/acquisition/spectra_acquire.py download bybit --period 1w --index indexes/bybit-1w.json | cpout
```

| Action     | What it does                                              | Network                   |
| ---------- | --------------------------------------------------------- | ------------------------- |
| `list`     | Show the presets                                          | no                        |
| `show`     | Print the recipe; changes nothing                         | no                        |
| `check`    | Save the recipe in the FinThesis checkout and validate it | no                        |
| `map`      | Discover which archives exist                             | yes, no archive downloads |
| `download` | Download archives, or reuse local copies                  | yes                       |

`check`, `map` and `download` write `spectra_raw_<hash>.toml` under `data/.config/workflows/data_engineering/acquisition/` in the FinThesis checkout, which FinThesis ignores in git. An existing recipe is never overwritten.

## Presets

All use USDT-quoted symbols. "Perpetual" means linear perpetual. A stream is one exchange, instrument and feed.

| Preset            | Exchanges                            | Assets               | Instruments     | Feeds                | Streams | Use                                |
| ----------------- | ------------------------------------ | -------------------- | --------------- | -------------------- | ------: | ---------------------------------- |
| `bybit`           | Bybit                                | BTC                  | perpetual       | trades, L2           |       2 | first experiments                  |
| `eth`             | Bybit                                | ETH                  | perpetual       | trades, L2           |       2 | second instrument                  |
| `sol`             | Bybit                                | SOL                  | perpetual       | trades, L2           |       2 | third instrument                   |
| `trades`          | Bybit                                | BTC                  | perpetual       | trades               |       1 | trade parsing, bars                |
| `depth`           | Bybit                                | BTC                  | perpetual       | L2                   |       1 | book reconstruction                |
| `spot`            | Bybit                                | BTC                  | spot            | trades, L2           |       2 | spot formats                       |
| `spot-perp`       | Bybit                                | BTC                  | spot, perpetual | trades, L2           |       4 | basis studies                      |
| `btc-eth`         | Bybit                                | BTC, ETH             | perpetual       | trades, L2           |       4 | two instruments                    |
| `basket`          | Bybit                                | BTC, ETH, SOL        | perpetual       | trades, L2           |       6 | multi-instrument scheduling        |
| `liquidity`       | Bybit                                | BTC, SOL, DOGE, LINK | perpetual       | trades, L2           |       8 | different liquidity and tick sizes |
| `pair`            | Bybit, Bitget                        | BTC                  | perpetual       | trades, L2           |       4 | two-venue merging                  |
| `cross`           | Bybit, Bitget, OKX                   | BTC                  | perpetual       | trades, L2           |       6 | multi-venue merging                |
| `cross-spot`      | Bybit, Bitget, OKX                   | BTC                  | spot            | trades, L2           |       6 | multi-venue spot                   |
| `cross-spot-perp` | Bybit, Bitget, OKX                   | BTC                  | spot, perpetual | trades, L2           |      12 | spot and perpetual across venues   |
| `all-trades`      | Bybit, Bitget, OKX, Gate.io, Binance | BTC                  | perpetual       | trades               |       5 | every trade adapter                |
| `all-depth`       | Bybit, Bitget, OKX, Gate.io          | BTC                  | perpetual       | L2                   |       4 | every L2 adapter                   |
| `mixed`           | all five                             | BTC                  | perpetual       | every supported feed |       9 | broadest merge                     |
| `grid`            | Bybit, Bitget, OKX                   | BTC, ETH, SOL        | spot, perpetual | trades, L2           |      36 | large benchmark workload           |

Binance historical acquisition has trades only. `mixed` says so when it runs, and asking for Binance L2 is an error.

## Periods

Dates are UTC. The start is included and the end is not. The end defaults to the fixed date **2026-10-01**, so the same command always asks for the same data, and datasets acquired separately cover the same window.

| Option                  | Default interval         |
| ----------------------- | ------------------------ |
| `--period 1d`           | 2026-09-30 to 2026-10-01 |
| `--period 1w` (default) | 2026-09-24 to 2026-10-01 |
| `--period 1m`           | 2026-09-01 to 2026-10-01 |
| `--period 3m`           | 2026-07-01 to 2026-10-01 |

Months are calendar months; a day that does not exist is clamped (one month before 31 March is the end of February). `--end` moves the window, and `--start` with `--end` sets any interval (`--start` overrides `--period`).

## Examples

```sh
# one week, one month, three months of Bybit BTC
python3 scripts/acquisition/spectra_acquire.py download bybit --period 1w | cpout
python3 scripts/acquisition/spectra_acquire.py download bybit --period 1m | cpout
python3 scripts/acquisition/spectra_acquire.py download bybit --period 3m | cpout
# several venues, several instruments, spot with perpetual
python3 scripts/acquisition/spectra_acquire.py download cross --period 1m | cpout
python3 scripts/acquisition/spectra_acquire.py download basket --period 1w | cpout
python3 scripts/acquisition/spectra_acquire.py download spot-perp --period 1w | cpout
# large benchmark workload
python3 scripts/acquisition/spectra_acquire.py download grid --period 1w | cpout
```

Launchers in `scripts/acquisition/scripts/` cover the common cases: `bybit_week.sh`, `bybit_month.sh`, `bybit_three_months.sh`, `multi_venue_week.sh`, `multi_venue_month.sh`, `multi_instrument_week.sh`, `spot_perpetual_week.sh`. They download by default, accept an action as first argument and pass other options on:

```sh
scripts/acquisition/scripts/multi_venue_week.sh map | cpout
scripts/acquisition/scripts/bybit_week.sh --testing | cpout
```

## Custom acquisition

Start from any preset and override it.

| Option         | Values                                             |
| -------------- | -------------------------------------------------- |
| `--venues`     | `bybit,bitget,okx,gateio,binance`                  |
| `--assets`     | base assets, e.g. `BTC,ETH,XRP`                    |
| `--markets`    | `spot`, `perp` or `spot,perp`                      |
| `--feeds`      | `trades`, `depth`, `both`, `available`             |
| `--gate-depth` | `incremental` (default) or `snapshot`              |
| `--refresh`    | repeat discovery instead of using FinThesis' cache |

```sh
python3 scripts/acquisition/spectra_acquire.py map cross --assets BTC,ETH,XRP --start 2026-09-10 --end 2026-09-12 | cpout
python3 scripts/acquisition/spectra_acquire.py map mixed --venues bybit,binance --feeds trades | cpout
```

For instrument types the script does not offer (inverse contracts, dated futures, options), write a FinThesis recipe and use `ft acquisition` directly.

## Where the data is

Files stay in FinThesis' configured storage, under `<data root>/raw`; the script prints the path as `Raw root`. `ft config show` shows the data root. Nothing is copied into Spectra.

Repeating a command reuses verified local copies and reports them as `reused`.

## Acquisition index

`--index FILE` writes a JSON record after a complete download (exit status 0). An existing file is never overwritten. `indexes/` and `*.acquisition.json` are ignored by git; the index contains paths from your machine.

| Field                                                                  | Contents                                                                                                               |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `raw_root`                                                             | directory the archive paths are relative to                                                                            |
| `preset`, `interval`, `recipe`, `recipe_path`, `environment`, `run_id` | what was asked and which run answered                                                                                  |
| `selection.archives[]`                                                 | `request` (exchange, instrument type, category, data type, symbol), `relative_path`, `sha256`, archive ids, source key |
| `requests[]`                                                           | per-stream discovery and nominal coverage as FinThesis reported it                                                     |

```python
import json
from pathlib import Path

index = json.loads(Path("indexes/bybit-1w.json").read_text())
for archive in index["selection"]["archives"]:
    path = Path(index["raw_root"]) / archive["relative_path"]
    print(archive["request"]["exchange"], archive["request"]["data_type"], path)
```

**Verification is at archive level only.** A checksum says the file is the one that was downloaded. It does not say that the recording has every event or that an order book can be reconstructed without gaps. Exchanges may also publish whole files that extend beyond the window.

## Storage and time

Run `map` first to see which archives exist and how many, then check free space with `df -h` on the data root. File sizes are not reported before download.

Gate.io discovery probes candidate files one by one at about one request per second, so long Gate.io intervals take a while: hourly L2 files over three months are about 2,200 probes.

## Known limitations (checked 2026-12-26)

- **Bitget trades before September 2026.** FinThesis rejects the filenames Bitget returns for intervals reaching into August 2026 or earlier (`Bitget archive filename does not match instrument/data type`). So `--period 3m` fails for presets with Bitget trades: `pair`, `cross`, `cross-spot`, `cross-spot-perp`, `all-trades`, `mixed`, `grid`. Use `--period 1m`, or `--venues bybit,okx` for three months.
- **Gate.io incremental L2** had no archive for 30 and 31 October 2026. If it is missing for your dates, try `--gate-depth snapshot` (a different recording format).
- Availability was checked with `map` for the presets and periods above, not by downloading them. Exchanges can change or remove archives.

## Troubleshooting

| Message or symptom                                            | What to do                                                                          |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `FinThesis CLI 'ft' not found`                                | Install FinThesis, add `~/.local/bin` to `PATH`, or pass `--ft`                     |
| `Invalid FinThesis project root`                              | Set `FINTHESIS_PROJECT_ROOT` or `--root` to the checkout                            |
| `SQLite operation failed`                                     | `ft database migrate --testing` (or `--production`)                                 |
| `Unknown choice`, `Binance ... trades only`, `cannot acquire` | That exchange and feed combination is not supported                                 |
| `discovered=0`, exit status 3                                 | No archive for that stream; check the symbol, date and exchange                     |
| `incomplete: observed archive intervals do not span request`  | The archives leave part of the window uncovered; move the window or drop the stream |
| Download interrupted                                          | Run the same command again; completed files are reused                              |
| Provider rate limits or errors                                | Wait and repeat; FinThesis retries and paces requests                               |
| Disk full                                                     | Free space or move FinThesis' data root, then repeat                                |

Exit status: `0` complete, `1` FinThesis reported a failed request, `2` configuration error, `3` incomplete or empty coverage.

## Tests

Offline, with `ft` and the exchanges faked; if `ft` is installed, every preset is also validated by it.

```sh
python3 -m unittest discover -s scripts/acquisition/tests
```
