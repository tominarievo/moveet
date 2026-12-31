"""Estimate 500m-mesh worker OD from municipality commute OD and mesh marginals."""

from __future__ import annotations

import csv
import math
from collections import defaultdict
from pathlib import Path

OUTSIDE_TOYAMA_CODE = "OUTSIDE_TOYAMA"


def load_od_csv(path: Path) -> dict[str, dict[str, float]]:
    flows: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    with open(path, encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            residence = (row.get("residence_code") or "").strip()
            workplace = (row.get("workplace_code") or "").strip()
            if not residence or not workplace:
                continue
            try:
                workers = float(row.get("workers") or 0)
            except ValueError:
                continue
            if workers > 0:
                flows[residence][workplace] += workers
    return {r: dict(w) for r, w in flows.items()}


def load_mesh_municipality(path: Path) -> tuple[dict[str, str], dict[str, str]]:
    mesh_to_muni: dict[str, str] = {}
    names: dict[str, str] = {}
    with open(path, encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            mesh = (row.get("mesh_code") or "").strip()
            muni = (row.get("municipality_code") or "").strip()
            if not mesh or not muni:
                continue
            mesh_to_muni[mesh] = muni
            name = (row.get("municipality_name") or "").strip()
            if name:
                names[muni] = name
    return mesh_to_muni, names


def load_map_bbox(path: Path) -> tuple[float, float, float, float] | None:
    if not path.exists():
        return None
    import json

    meta = json.loads(path.read_text(encoding="utf-8"))
    bbox = meta.get("bbox")
    if isinstance(bbox, list) and len(bbox) == 4:
        return tuple(float(v) for v in bbox)  # type: ignore[return-value]
    return None


def _in_bbox(lat: float, lon: float, bbox) -> bool:
    if bbox is None:
        return True
    min_lon, min_lat, max_lon, max_lat = bbox
    return min_lon <= lon <= max_lon and min_lat <= lat <= max_lat


def _largest_remainder(weights: dict, total: int) -> dict:
    if total <= 0 or not weights:
        return {}
    positive = {k: float(v) for k, v in weights.items() if v > 0}
    weight_sum = sum(positive.values())
    if weight_sum <= 0:
        return {}
    quotas = []
    counts = {}
    assigned = 0
    for key in sorted(positive):
        quota = total * positive[key] / weight_sum
        base = int(math.floor(quota))
        counts[key] = base
        assigned += base
        quotas.append((quota - base, key))
    quotas.sort(key=lambda item: (-item[0], item[1]))
    for i in range(total - assigned):
        counts[quotas[i % len(quotas)][1]] += 1
    return counts


def estimate_worker_od_plan(
    *,
    home_rows: list[dict],
    all_pop_rows: list[dict],
    all_emp_rows: list[dict],
    mesh_municipality: dict[str, str],
    municipality_names: dict[str, str],
    od_flows: dict[str, dict[str, float]],
    map_bbox,
    audience_ratio: float,
    avg_visit_rate: float,
    scale: float,
) -> dict:
    """Allocate OD commuters to home/work mesh pairs and integer worker trips.

    Home meshes are the current trade-area rows. Workplace meshes come from all
    500m employee meshes in the source data; only meshes whose centers lie in
    the map bbox are routable, the rest are counted as outside-map.
    """
    muni_pop: dict[str, float] = defaultdict(float)
    for row in all_pop_rows:
        muni = mesh_municipality.get(row["mesh_code"])
        if muni:
            muni_pop[muni] += float(row.get("raw", 0))

    emp_by_muni: dict[str, list[tuple[dict, bool]]] = defaultdict(list)
    muni_emp_total: dict[str, float] = defaultdict(float)
    for row in all_emp_rows:
        raw = float(row.get("raw", 0))
        if raw <= 0:
            continue
        muni = mesh_municipality.get(row["mesh_code"])
        if not muni:
            continue
        inside = _in_bbox(row["lat"], row["lon"], map_bbox)
        emp_by_muni[muni].append((row, inside))
        muni_emp_total[muni] += raw

    pair_weights: dict[tuple[str, str], float] = defaultdict(float)
    pair_rows: dict[tuple[str, str], tuple[dict, dict]] = {}
    workers_home = 0.0
    workers_in_map = 0.0
    workers_outside_map = 0.0
    workers_outside_toyama = 0.0
    workers_unmapped_residence = 0.0

    for home in home_rows:
        home_code = home["mesh_code"]
        residence = mesh_municipality.get(home_code)
        if not residence or residence not in od_flows:
            workers_unmapped_residence += 1
            continue
        population = float(home.get("population_total", 0))
        muni_total_pop = muni_pop.get(residence, 0.0)
        if population <= 0 or muni_total_pop <= 0:
            continue
        flows = od_flows[residence]
        commuter_total = sum(float(v) for v in flows.values())
        if commuter_total <= 0:
            continue
        home_workers = commuter_total * population / muni_total_pop
        workers_home += home_workers
        for workplace, flow in flows.items():
            dest_workers = home_workers * float(flow) / commuter_total
            if workplace == OUTSIDE_TOYAMA_CODE or workplace not in muni_emp_total:
                workers_outside_toyama += dest_workers
                continue
            total_emp = muni_emp_total.get(workplace, 0.0)
            if total_emp <= 0:
                workers_outside_map += dest_workers
                continue
            for emp_row, inside in emp_by_muni[workplace]:
                mesh_workers = dest_workers * float(emp_row["raw"]) / total_emp
                if not inside:
                    workers_outside_map += mesh_workers
                    continue
                workers_in_map += mesh_workers
                key = (home_code, emp_row["mesh_code"])
                pair_weights[key] += (
                    mesh_workers * audience_ratio * avg_visit_rate / scale
                )
                pair_rows[key] = (home, emp_row)

    eligible_workers_home = workers_home * audience_ratio
    eligible_emp_total = workers_in_map * audience_ratio
    worker_daily_visitors = eligible_emp_total * avg_visit_rate
    worker_potential = int(math.floor(worker_daily_visitors / scale + 0.5))
    pair_counts = _largest_remainder(pair_weights, worker_potential)

    worker_pairs: list[dict] = []
    worker_home_alloc = {row["mesh_code"]: 0 for row in home_rows}
    work_alloc: dict[str, int] = {}
    for key, count in sorted(pair_counts.items()):
        if count <= 0:
            continue
        home, emp = pair_rows[key]
        worker_home_alloc[home["mesh_code"]] = (
            worker_home_alloc.get(home["mesh_code"], 0) + count
        )
        work_alloc[emp["mesh_code"]] = work_alloc.get(emp["mesh_code"], 0) + count
        worker_pairs.extend([{"work": emp, "home": home}] * count)

    return {
        "worker_pairs": worker_pairs,
        "worker_home_alloc": worker_home_alloc,
        "work_alloc": work_alloc,
        "workers_home": workers_home,
        "workers_in_map": workers_in_map,
        "workers_outside_map": workers_outside_map,
        "workers_outside_toyama": workers_outside_toyama,
        "workers_unmapped_residence": workers_unmapped_residence,
        "eligible_workers_home": eligible_workers_home,
        "eligible_emp_total": eligible_emp_total,
        "worker_daily_visitors": worker_daily_visitors,
        "worker_potential": worker_potential,
        "stats": {
            "method": "e-Stat 2020 Census commute OD (table 3) disaggregated with 500m mesh margins",
            "workersLivingInTradeArea": round(workers_home, 1),
            "workersWithRoutableWorkplace": round(workers_in_map, 1),
            "workersOutsideMap": round(workers_outside_map, 1),
            "workersOutsideToyama": round(workers_outside_toyama, 1),
            "unmappedResidenceMeshes": workers_unmapped_residence,
            "mapBbox": list(map_bbox) if map_bbox else None,
        },
    }
