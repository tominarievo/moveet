"""Configuration parsing and validation for stores.json and helper payloads."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

from .geometry import normalize_geometry
from .paths import DEFAULT_SCALE, DEFAULT_STORES


@dataclass(frozen=True)
class StoresConfig:
    path: Path
    area: dict
    target: dict
    competitors: list[dict]
    huff: dict
    scale: float
    excluded: set[str]
    audience: list[dict]
    mode: dict


def parse_trade_area(cfg: dict, path: Path) -> dict:
    """Circle ({type: radius}) or GeoJSON Polygon/MultiPolygon trade area."""
    if "trade_area" in cfg:
        raw = cfg["trade_area"]
        if not isinstance(raw, dict):
            raise SystemExit(f"trade_area in {path} must be an object")
        kind = raw.get("type")
        if kind == "radius" or (kind is None and "radius_km" in raw):
            area = dict(raw)
            area["type"] = "radius"
        elif kind in ("geojson", "file") or "path" in raw:
            geo_path = Path(raw.get("path", ""))
            if not geo_path.is_absolute():
                geo_path = path.parent / geo_path
            if not geo_path.exists():
                raise SystemExit(f"Trade area GeoJSON not found: {geo_path}")
            geometry = normalize_geometry(
                json.loads(geo_path.read_text(encoding="utf-8")), str(geo_path)
            )
            area = {"type": geometry["type"].lower(), "geometry": geometry}
        else:
            geometry = normalize_geometry(raw, str(path))
            area = {"type": geometry["type"].lower(), "geometry": geometry}
    else:
        legacy = cfg.get("area")
        if not isinstance(legacy, dict):
            raise SystemExit(f"stores config {path} needs trade_area (or legacy area)")
        area = {**legacy, "type": "radius"}
    if area["type"] == "radius":
        for key in ("center_lat", "center_lon", "radius_km"):
            if not isinstance(area.get(key), (int, float)):
                raise SystemExit(f"radius trade_area needs numeric {key} in {path}")
        if area["radius_km"] <= 0:
            raise SystemExit(f"trade_area radius_km in {path} must be positive")
    return area


def parse_audience(cfg: object, path: Path) -> list[dict]:
    """Parse one condition or a list/{"conditions": [...]} of OR conditions."""
    raw = cfg
    if raw is None:
        items: list = [{}]
    elif isinstance(raw, list):
        items = raw
    elif isinstance(raw, dict):
        if isinstance(raw.get("conditions"), list):
            items = raw["conditions"]
        else:
            items = [raw]
    else:
        raise SystemExit(f"audience in {path} must be an object, list, or {{conditions: [...]}}")
    if not items:
        raise SystemExit(f"audience in {path} needs at least one condition")
    conditions = []
    for index, item in enumerate(items):
        if not isinstance(item, dict):
            raise SystemExit(f"audience condition {index + 1} in {path} must be an object")
        age_min = int(item.get("age_min", 0))
        age_max = int(item.get("age_max", 120))
        sex = str(item.get("sex", "all")).lower()
        if sex not in ("all", "male", "female"):
            raise SystemExit(f"audience condition {index + 1}.sex must be one of: all, male, female")
        if age_min < 0 or age_max > 120 or age_min > age_max:
            raise SystemExit(
                f"audience condition {index + 1} age_min/age_max must satisfy "
                "0 <= age_min <= age_max <= 120"
            )
        rate = float(item.get("daily_visit_rate", 1.0))
        if not (0.0 <= rate <= 1.0):
            raise SystemExit(
                f"audience condition {index + 1}.daily_visit_rate must be between 0 and 1"
            )
        conditions.append(
            {
                "age_min": age_min,
                "age_max": age_max,
                "sex": sex,
                "daily_visit_rate": rate,
            }
        )
    return conditions


def parse_mode(cfg: object, path: Path) -> dict:
    raw = cfg or {}
    if not isinstance(raw, dict):
        raise SystemExit(f"mode in {path} must be an object")
    car_share = float(raw.get("car_share", 1.0))
    if not (0.0 <= car_share <= 1.0):
        raise SystemExit("mode.car_share must be between 0 and 1")
    return {"car_share": car_share}


def _validate_store_number_fields(store: dict) -> tuple[bool, bool]:
    lat_ok = isinstance(store.get("lat"), (int, float)) and isinstance(
        store.get("lon"), (int, float)
    )
    store.setdefault("attractiveness", 1.0)
    att_ok = (
        isinstance(store.get("attractiveness"), (int, float))
        and store["attractiveness"] > 0
    )
    return lat_ok, att_ok


def load_stores(path: Path) -> StoresConfig:
    cfg = json.loads(path.read_text(encoding="utf-8"))
    target = cfg["target_store"]
    competitors = cfg.get("competitors", [])
    area = parse_trade_area(cfg, path)
    huff = cfg.get("huff", {})
    excluded = {str(code) for code in cfg.get("exclude_origin_meshes", [])}
    scale = float(cfg.get("scale", DEFAULT_SCALE))
    if scale <= 0:
        raise SystemExit(f"scale in {path} must be positive")
    audience = parse_audience(cfg.get("audience"), path)
    mode = parse_mode(cfg.get("mode"), path)
    for store in [target, *competitors]:
        if not isinstance(store.get("lat"), (int, float)) or not isinstance(
            store.get("lon"), (int, float)
        ):
            raise SystemExit(f"Store {store.get('id')} needs numeric lat/lon in {path}")
        store.setdefault("attractiveness", 1.0)
        if store["attractiveness"] <= 0:
            raise SystemExit(f"Store {store.get('id')} attractiveness must be > 0")
    return StoresConfig(
        path=path,
        area=area,
        target=target,
        competitors=competitors,
        huff=huff,
        scale=scale,
        excluded=excluded,
        audience=audience,
        mode=mode,
    )


def load_huff_settings(
    payload: dict, defaults_path: Path = DEFAULT_STORES
) -> tuple[dict, list[dict], float]:
    """Read target/competitors/huff from a helper request, falling back to stores.json."""
    defaults = json.loads(defaults_path.read_text(encoding="utf-8"))
    target = payload.get("target_store", defaults.get("target_store"))
    if not isinstance(target, dict):
        raise ValueError("target_store must be an object")
    competitors = payload.get("competitors", defaults.get("competitors", []))
    if not isinstance(competitors, list):
        raise ValueError("competitors must be a list")
    huff = payload.get("huff", defaults.get("huff", {}))
    if not isinstance(huff, dict):
        raise ValueError("huff must be an object")
    beta = float(huff.get("decay_beta_per_km", 0.5))
    if beta < 0:
        raise ValueError("huff.decay_beta_per_km must be non-negative")
    for store in [target, *competitors]:
        if not isinstance(store, dict):
            raise ValueError("store must be an object")
        if not isinstance(store.get("lat"), (int, float)) or not isinstance(
            store.get("lon"), (int, float)
        ):
            raise ValueError("store needs numeric lat/lon")
        store.setdefault("attractiveness", 1.0)
        if (
            not isinstance(store["attractiveness"], (int, float))
            or store["attractiveness"] <= 0
        ):
            raise ValueError("store attractiveness must be > 0")
    return target, competitors, beta
