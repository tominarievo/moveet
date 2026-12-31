"""Huff store-choice shares and population-level helper summary."""

from __future__ import annotations

import math

from .geometry import haversine_km
from .population import eligible_population, full_audience_condition


def huff_share(lat: float, lon: float, target: dict, competitors: list[dict], beta: float) -> float:
    def weight(store: dict) -> float:
        d = haversine_km(lat, lon, store["lat"], store["lon"])
        return float(store["attractiveness"]) * math.exp(-beta * d)

    target_w = weight(target)
    comp_w = sum(weight(c) for c in competitors)
    if target_w <= 0:
        return 0.0
    return target_w / (target_w + comp_w)


def summarize_population_huff(
    pop_rows: list[dict],
    age_sex: dict | None,
    audience: list[dict],
    target: dict,
    competitors: list[dict],
    beta: float,
) -> dict:
    """Aggregate population and target-store visitors for the helper API."""
    population = sum(row["raw"] for row in pop_rows)
    full_condition = full_audience_condition(audience)
    breakdown = [
        {
            **condition,
            "eligiblePopulation": 0.0,
            "estimatedDailyVisitors": 0.0,
            "estimatedTargetDailyVisitors": 0.0,
        }
        for condition in audience
    ]
    target_daily_visitors = 0.0
    share_min = None
    share_max = None
    shares_by_mesh = {
        row["mesh_code"]: huff_share(
            row["lat"], row["lon"], target, competitors, beta
        )
        for row in pop_rows
    }
    for share in shares_by_mesh.values():
        share_min = share if share_min is None else min(share_min, share)
        share_max = share if share_max is None else max(share_max, share)
    if full_condition is not None:
        eligible = float(population)
        daily_visitors = eligible * full_condition["daily_visit_rate"]
        breakdown[0]["eligiblePopulation"] = eligible
        breakdown[0]["estimatedDailyVisitors"] = daily_visitors
        for row in pop_rows:
            row_visitors = float(row["raw"]) * full_condition["daily_visit_rate"]
            row_target = row_visitors * shares_by_mesh[row["mesh_code"]]
            target_daily_visitors += row_target
            breakdown[0]["estimatedTargetDailyVisitors"] += row_target
    else:
        if age_sex is None:
            raise SystemExit("age/sex table is required when audience is filtered")
        eligible = 0.0
        daily_visitors = 0.0
        for row in pop_rows:
            counts = age_sex.get(row["mesh_code"])
            share = shares_by_mesh[row["mesh_code"]]
            row_eligible, row_visitors = eligible_population(counts, audience)
            eligible += row_eligible
            daily_visitors += row_visitors
            target_daily_visitors += row_visitors * share
            for index, condition in enumerate(audience):
                condition_eligible, condition_visitors = eligible_population(
                    counts, [condition]
                )
                breakdown[index]["eligiblePopulation"] += condition_eligible
                breakdown[index]["estimatedDailyVisitors"] += condition_visitors
                breakdown[index]["estimatedTargetDailyVisitors"] += (
                    condition_visitors * share
                )
    for entry in breakdown:
        entry["eligiblePopulation"] = round(entry["eligiblePopulation"], 1)
        entry["estimatedDailyVisitors"] = round(entry["estimatedDailyVisitors"], 1)
        entry["estimatedTargetDailyVisitors"] = round(
            entry["estimatedTargetDailyVisitors"], 1
        )
    return {
        "population": population,
        "eligiblePopulation": eligible,
        "estimatedDailyVisitors": daily_visitors,
        "estimatedTargetDailyVisitors": round(target_daily_visitors, 1),
        "targetShare": target_daily_visitors / daily_visitors if daily_visitors else 0.0,
        "targetShareMin": share_min or 0.0,
        "targetShareMax": share_max or 0.0,
        "averageVisitRate": daily_visitors / eligible if eligible else 0.0,
        "eligibleShare": eligible / population if population else 0.0,
        "populationMeshes": len(pop_rows),
        "conditionBreakdown": breakdown,
    }
