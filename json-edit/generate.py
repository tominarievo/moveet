#!/usr/bin/env python3
"""Generate Moveet scenarios for Toyama workplace -> store -> home trips.

Everything for this experiment lives in this folder (json-edit/):
the tool, competition setup, downloaded e-Stat cache, and outputs. (The
Moveet simulator itself has small additions for vehicle weighting and
per-road congestion reporting; see README.md.)

Trips modelled
--------------
1. Worker chains: workplace mesh -> store -> home mesh.
2. Home round trips: home mesh -> store -> home mesh (non-workers by default).

Store choice share
------------------
The probability of choosing the target store is a Huff-style share:

    P(home) = A_target * exp(-beta * d(home, target))
              / ( A_target * exp(-beta * d(home, target))
                  + sum_c A_c * exp(-beta * d(home, c)) )

where d is straight-line distance in km and A is attractiveness. The share
therefore varies with each home mesh and with the competitors in stores.json.
Worker chains (workplace -> store -> home) also multiply each store weight by
exp(-gamma * detour_minutes), where the detour is the extra road-network
travel time of home -> store -> workplace against home -> work. Only the share
choosing the target store is turned into scenario trips; those who choose
another store (or no store) are not generated.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

from mjedit.paths import (  # noqa: E402
    DEFAULT_DATA_DIR,
    DEFAULT_DURATION_HOURS,
    DEFAULT_MAP_META,
    DEFAULT_DETOUR_GAMMA_PER_MIN,
    DEFAULT_MESH_MUNICIPALITY_PATH,
    DEFAULT_NAME,
    DEFAULT_NETWORK,
    DEFAULT_OD_PATH,
    DEFAULT_OUT_DIR,
    DEFAULT_PUBLISH_DIR,
    DEFAULT_SCALE,
    DEFAULT_SCENARIO_START_HOUR,
    DEFAULT_SEED,
    DEFAULT_STORE_DWELL,
    DEFAULT_STORES,
)
from mjedit import pipeline  # noqa: E402


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "Generate a Moveet scenario for Toyama workplace -> store -> home and "
            "home -> store -> home trips with competing-store shares (Huff model)."
        ),
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )
    parser.add_argument("--stores", type=Path, default=DEFAULT_STORES,
                        help="store/competition configuration JSON")
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA_DIR,
                        help="cache for e-Stat tables; downloaded/extracted if absent")
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR,
                        help="output directory (inside this folder by default)")
    parser.add_argument("--name", default=DEFAULT_NAME,
                        help="base filename (without extension) for outputs")
    parser.add_argument("--scale", type=float, default=None,
                        help="override scale from stores.json (people/employees per potential trip, 1:scale)")
    parser.add_argument("--seed", type=int, default=DEFAULT_SEED,
                        help="seed for home pairing, share sampling and timing")
    parser.add_argument("--beta", type=float, default=None,
                        help="override Huff distance-decay beta per km from stores.json")
    parser.add_argument("--home-population", choices=["nonworkers", "all"], default="nonworkers",
                        help="'nonworkers' = population minus employees; 'all' = all residents")
    parser.add_argument("--scenario-start-hour", type=float, default=DEFAULT_SCENARIO_START_HOUR)
    parser.add_argument("--duration-hours", type=float, default=DEFAULT_DURATION_HOURS)
    parser.add_argument("--worker-start-hour", type=float, default=16.0)
    parser.add_argument("--worker-end-hour", type=float, default=20.0)
    parser.add_argument("--home-start-hour", type=float, default=20.0)
    parser.add_argument("--home-end-hour", type=float, default=24.0)
    parser.add_argument("--store-dwell-seconds", type=int, default=DEFAULT_STORE_DWELL)
    parser.add_argument("--commute-od", type=Path, default=DEFAULT_OD_PATH,
                        help="municipality commute OD CSV (e-Stat 2020 Census table 3)")
    parser.add_argument("--mesh-municipality", type=Path, default=DEFAULT_MESH_MUNICIPALITY_PATH,
                        help="500m mesh to municipality code mapping CSV")
    parser.add_argument("--map-meta", type=Path, default=DEFAULT_MAP_META,
                        help="simulator map meta.json providing the routable bbox")
    parser.add_argument("--network", type=Path, default=DEFAULT_NETWORK,
                        help="simulator network.geojson for road-network store detours")
    parser.add_argument("--detour-gamma", type=float, default=None,
                        help="override huff.detour_gamma_per_min (per minute of road-network detour)")
    parser.add_argument("--no-road-detour", action="store_true",
                        help="disable road-network detour factor for worker store choice")
    parser.add_argument("--no-commute-od", action="store_true",
                        help="disable OD-based worker mesh estimation (legacy Hamilton pairing)")
    parser.add_argument("--publish-dir", type=Path, default=DEFAULT_PUBLISH_DIR,
                        help="static launcher page + data served by the UI dev server")
    parser.add_argument("--no-publish", action="store_true",
                        help="do not publish the standalone page under apps/ui/public")
    return parser.parse_args()


def main() -> int:
    return pipeline.run(parse_args())


if __name__ == "__main__":
    raise SystemExit(main())
