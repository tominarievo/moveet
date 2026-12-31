#!/usr/bin/env python3
"""Count total and audience-matched population inside a trade area.

Reads JSON from stdin: {"trade_area": <GeoJSON or radius object>, "audience": {...}}
Writes JSON to stdout with population, eligiblePopulation and mesh count.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

from mjedit.config import (  # noqa: E402
    load_huff_settings,
    parse_audience,
    parse_trade_area,
)
from mjedit.estat import (  # noqa: E402
    ensure_source_csv,
    read_age_sex_rows,
    read_mesh_rows,
)
from mjedit.huff import summarize_population_huff  # noqa: E402
from mjedit.paths import DEFAULT_DATA_DIR, DEFAULT_STORES, SOURCES  # noqa: E402
from mjedit.population import full_audience_condition  # noqa: E402


def main() -> int:
    try:
        payload = json.load(sys.stdin)
        trade_area = payload.get("trade_area")
        if not isinstance(trade_area, dict):
            raise ValueError("trade_area must be an object")
        area = parse_trade_area({"trade_area": trade_area}, DEFAULT_STORES)
        audience = parse_audience(payload.get("audience"), DEFAULT_STORES)
        target, competitors, beta = load_huff_settings(payload)
        data_dir = Path(os.environ.get("JSON_EDIT_DATA_DIR", str(DEFAULT_DATA_DIR)))
        population_csv = ensure_source_csv("population", data_dir)
        pop_rows = read_mesh_rows(population_csv, SOURCES["population"]["field"], area)
        age_sex = None
        if full_audience_condition(audience) is None:
            age_sex_csv = ensure_source_csv("age_sex", data_dir)
            age_sex = read_age_sex_rows(age_sex_csv, area)
        summary = summarize_population_huff(
            pop_rows, age_sex, audience, target, competitors, beta
        )
        print(
            json.dumps(
                {
                    "ok": True,
                    **summary,
                    "audience": audience,
                    "huff": {
                        "decay_beta_per_km": beta,
                        "targetStore": target.get("name") or "target",
                        "competitorCount": len(competitors),
                    },
                },
                ensure_ascii=False,
            )
        )
        return 0
    except SystemExit as error:
        print(json.dumps({"ok": False, "error": str(error)}, ensure_ascii=False))
        return 1
    except Exception as error:  # noqa: BLE001
        print(json.dumps({"ok": False, "error": str(error)}, ensure_ascii=False))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
