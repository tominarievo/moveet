"""Paths, constants, and e-Stat source declarations for json-edit."""

from __future__ import annotations

from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
REPO_ROOT = HERE.parent
DEFAULT_STORES = HERE / "stores.json"
DEFAULT_OUT_DIR = HERE / "out"
DEFAULT_DATA_DIR = HERE / ".cache" / "estat-mesh"
DEFAULT_PUBLISH_DIR = REPO_ROOT / "apps" / "ui" / "public" / "json-edit"
DEFAULT_NAME = "toyama-work-store-home"
DEFAULT_SCALE = 100.0
DEFAULT_SEED = 20261229
DEFAULT_STORE_DWELL = 60
DEFAULT_FINAL_DWELL = 1
DEFAULT_SCENARIO_START_HOUR = 7.0
DEFAULT_DURATION_HOURS = 18.0
WEB_DIR = HERE / "web"
DEFAULT_OD_PATH = HERE / "od" / "toyama-2020-od.csv"
DEFAULT_MESH_MUNICIPALITY_PATH = HERE / "od" / "toyama-2020-mesh-municipality.csv"
DEFAULT_MAP_META = REPO_ROOT / "apps" / "simulator" / "data" / "maps" / "toyama-5km" / "meta.json"
DEFAULT_NETWORK = REPO_ROOT / "apps" / "simulator" / "data" / "maps" / "toyama-5km" / "network.geojson"
DEFAULT_DETOUR_GAMMA_PER_MIN = 0.05

SOURCES = {
    "population": {
        "stats_id": "T001141",
        "label": "令和2年国勢調査 500mメッシュ（夜間人口）",
        "field": "T001141001",
        "field_label": "人口（総数）",
        "url": "https://www.e-stat.go.jp/gis/statmap-search/data?statsId=T001141&code=16&downloadType=2",
        "csv_name": "tblT001141H16.txt",
    },
    "employees": {
        "stats_id": "T001163",
        "label": "令和3年経済センサス‐活動調査 500mメッシュ（従業者）",
        "field": "T001163108",
        "field_label": "従業者数 Ａ～Ｓ全産業",
        "url": "https://www.e-stat.go.jp/gis/statmap-search/data?statsId=T001163&code=16&downloadType=2",
        "csv_name": "tblT001163H16.txt",
    },
    "age_sex": {
        "stats_id": "T001173",
        "label": "令和2年国勢調査 500mメッシュ（5歳階級・男女別人口）",
        "url": "https://www.e-stat.go.jp/gis/statmap-search/data?statsId=T001173&code=16&downloadType=2",
        "csv_name": "tblT001173H16.txt",
    },
}

# T001173004..: 5-year age bands, total / male / female in each block of 3.
AGE_BANDS = [
    (0, 4), (5, 9), (10, 14), (15, 19), (20, 24), (25, 29),
    (30, 34), (35, 39), (40, 44), (45, 49), (50, 54), (55, 59),
    (60, 64), (65, 69), (70, 74), (75, 79), (80, 84), (85, 89),
    (90, 94), (95, 200),
]
