"""Check Tideline CSVs for timestamp binning (e.g. the 15.625 ms Windows tick).

Usage:  python3 check_binning.py ../../data/*.csv ../../data/*/*.csv
        python3 check_binning.py --step 15.625 FILE...

For each file, press times are rebuilt on the run's own timeline
(press_ms + cycle * drop period) and tested for clustering on a grid of
`step` ms. `fit` runs from 0 (no binning) to 1 (every press on the grid);
files at or above 0.5 are reported as binned. Averages are unaffected by
binning; single presses and histogram bins finer than one step are not
reliable. Standard library only.
"""
import argparse
import csv
import math
import re
import sys
from pathlib import Path

# Drop period (ms) by the speed tag in the filename (public/game-config.json
# "speeds"). Files without a speed tag predate v0.2: 0.33 Hz drops.
PERIOD_MS = {"slow": 1500.0, "fast": 1000.0, "extreme": 500.0}
LEGACY_PERIOD_MS = 1000 / 0.33
SPEED_RE = re.compile(r"_(slow|fast|extreme)(?:_ns)?_\d{8}-\d{6}")
MIN_PRESSES = 20


def period_for(path: Path) -> float:
    m = SPEED_RE.search(path.name)
    return PERIOD_MS[m.group(1)] if m else LEGACY_PERIOD_MS


def grid_fit(times: list[float], step: float) -> float:
    """Mean resultant length of the times' phases on a `step` ms grid."""
    z = sum(complex(math.cos(2 * math.pi * t / step), math.sin(2 * math.pi * t / step)) for t in times)
    return abs(z) / len(times)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("files", nargs="+", type=Path)
    ap.add_argument("--step", type=float, default=15.625, help="grid step in ms (default: 15.625, the Windows tick)")
    ap.add_argument("--period", type=float, help="drop period in ms, overriding the filename's speed tag")
    args = ap.parse_args()

    for path in args.files:
        with path.open(encoding="utf-8-sig", newline="") as fh:
            rows = [r for r in csv.DictReader(fh) if r.get("press_ms")]
        if len(rows) < MIN_PRESSES:
            print(f"{path.name}: too few presses ({len(rows)})")
            continue
        period = args.period or period_for(path)
        times = [int(r["press_ms"]) + int(r["cycle"]) * period for r in rows]
        fit = grid_fit(times, args.step)
        verdict = "BINNED" if fit >= 0.5 else "ok"
        print(f"{path.name}: {verdict:6}  fit {fit:.2f}  presses {len(rows)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
