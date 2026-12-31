"""Audience filtering, eligible population, and deterministic allocation."""

from __future__ import annotations

import math

from .paths import AGE_BANDS


def full_audience_condition(conditions: list[dict]) -> dict | None:
    """A single condition covering all ages and sexes lets us use total population."""
    if len(conditions) != 1:
        return None
    condition = conditions[0]
    if (
        condition["age_min"] <= 0
        and condition["age_max"] >= 120
        and condition["sex"] == "all"
    ):
        return condition
    return None


def eligible_population(
    counts: dict[str, list[float]] | None, conditions: list[dict]
) -> tuple[float, float]:
    """Return (union eligible population, daily-visit weighted population).

    Conditions are combined with OR. When one person matches several
    conditions, the highest daily_visit_rate among them is used.
    """
    if not counts:
        return 0.0, 0.0
    eligible = 0.0
    weighted = 0.0
    for sex_key in ("male", "female"):
        series = counts[sex_key]
        for index, (low, high) in enumerate(AGE_BANDS):
            if high >= 200:
                # 95歳以上 is open-ended; treat the band as one age (95).
                matching = [
                    condition
                    for condition in conditions
                    if condition["sex"] in ("all", sex_key)
                    and condition["age_min"] <= low <= condition["age_max"]
                ]
                if not matching:
                    continue
                eligible += series[index]
                weighted += series[index] * max(c["daily_visit_rate"] for c in matching)
                continue
            band_size = high - low + 1
            covered = 0
            rate_sum = 0.0
            for age in range(low, high + 1):
                matching = [
                    condition
                    for condition in conditions
                    if condition["sex"] in ("all", sex_key)
                    and condition["age_min"] <= age <= condition["age_max"]
                ]
                if not matching:
                    continue
                covered += 1
                rate_sum += max(c["daily_visit_rate"] for c in matching)
            if covered:
                eligible += series[index] * (covered / band_size)
                weighted += series[index] * (rate_sum / band_size)
    return eligible, weighted


def annotate_population_rows(
    pop_rows: list[dict], age_sex: dict | None, audience: list[dict]
) -> dict:
    """Populate eligible_population/daily_visitors per mesh and return totals."""
    for row in pop_rows:
        row["population_total"] = row["raw"]
        row["eligible_population"] = float(row["raw"])
        row["daily_visitors"] = 0.0
    full_condition = full_audience_condition(audience)
    if full_condition is not None:
        for row in pop_rows:
            row["eligible_population"] = float(row["raw"])
            row["daily_visitors"] = float(row["raw"]) * full_condition["daily_visit_rate"]
    else:
        if age_sex is None:
            raise SystemExit("age/sex table is required when audience is filtered")
        for row in pop_rows:
            eligible, daily_visitors = eligible_population(
                age_sex.get(row["mesh_code"]), audience
            )
            row["eligible_population"] = eligible
            row["daily_visitors"] = daily_visitors
    for row in pop_rows:
        row["raw"] = row["eligible_population"]
    eligible_pop_total = sum(r["eligible_population"] for r in pop_rows)
    daily_visitors_pop_total = sum(r["daily_visitors"] for r in pop_rows)
    pop_total = sum(r["population_total"] for r in pop_rows)
    return {
        "eligible_pop_total": eligible_pop_total,
        "daily_visitors_pop_total": daily_visitors_pop_total,
        "pop_total": pop_total,
        "audience_ratio": eligible_pop_total / pop_total if pop_total else 0.0,
        "avg_visit_rate": (
            daily_visitors_pop_total / eligible_pop_total if eligible_pop_total else 0.0
        ),
    }


def compute_demand_metrics(
    pop_rows: list[dict],
    emp_rows: list[dict],
    *,
    pop_total: float,
    emp_total: float,
    audience_ratio: float,
    avg_visit_rate: float,
    eligible_pop_total: float,
    daily_visitors_pop_total: float,
    home_population: str,
    scale: float,
    overrides: dict | None = None,
) -> dict:
    # No employee age/sex breakdown exists in the 500m economic census mesh;
    # apply the trade area's eligible share and average visit rate as proxies.
    eligible_emp_total = emp_total * audience_ratio
    worker_daily_visitors = eligible_emp_total * avg_visit_rate
    nonworker_pop = max(0.0, eligible_pop_total - eligible_emp_total)
    home_population_total = (
        eligible_pop_total if home_population == "all" else nonworker_pop
    )
    home_daily_visitors = (
        daily_visitors_pop_total
        if home_population == "all"
        else max(0.0, daily_visitors_pop_total - worker_daily_visitors)
    )
    if overrides:
        eligible_emp_total = overrides.get("eligible_emp_total", eligible_emp_total)
        worker_daily_visitors = overrides.get(
            "worker_daily_visitors", worker_daily_visitors
        )
        nonworker_pop = overrides.get("nonworker_pop", nonworker_pop)
        home_population_total = overrides.get(
            "home_population", home_population_total
        )
        home_daily_visitors = overrides.get(
            "home_daily_visitors", home_daily_visitors
        )
    worker_potential = overrides.get(
        "worker_potential",
        int(math.floor(worker_daily_visitors / scale + 0.5)),
    ) if overrides else int(math.floor(worker_daily_visitors / scale + 0.5))
    home_potential = int(math.floor(home_daily_visitors / scale + 0.5))
    if worker_potential <= 0 and home_potential <= 0:
        raise SystemExit(
            "No potential trips; use a smaller --scale, higher audience daily_visit_rate "
            "or wider trade_area/audience"
        )
    return {
        "pop_total": pop_total,
        "emp_total": emp_total,
        "eligible_pop_total": eligible_pop_total,
        "daily_visitors_pop_total": daily_visitors_pop_total,
        "audience_ratio": audience_ratio,
        "avg_visit_rate": avg_visit_rate,
        "eligible_emp_total": eligible_emp_total,
        "worker_daily_visitors": worker_daily_visitors,
        "nonworker_pop": nonworker_pop,
        "home_population": home_population_total,
        "home_daily_visitors": home_daily_visitors,
        "worker_potential": worker_potential,
        "home_potential": home_potential,
        "eligible_workers_home": overrides.get(
            "eligible_workers_home", eligible_emp_total
        ) if overrides else eligible_emp_total,
    }


def hamilton_allocate(target: int, rows: list[dict]) -> dict[str, int]:
    """Allocate target whole units across rows proportional to raw counts."""
    result = {r["mesh_code"]: 0 for r in rows}
    if target <= 0:
        return result
    positive = [r for r in rows if r["raw"] > 0]
    total = sum(r["raw"] for r in positive)
    if total <= 0:
        return result
    quotas = []
    assigned = 0
    for r in positive:
        q = target * r["raw"] / total
        base = int(math.floor(q))
        result[r["mesh_code"]] = base
        assigned += base
        quotas.append((q - base, r["raw"], r["mesh_code"]))
    quotas.sort(key=lambda x: (-x[0], -x[1], x[2]))
    for i in range(target - assigned):
        result[quotas[i % len(quotas)][2]] += 1
    assert sum(result.values()) == target
    return result


def expand_slots(rows: list[dict], allocation: dict[str, int]) -> list[dict]:
    by_code = {r["mesh_code"]: r for r in rows}
    slots = []
    for code in sorted(allocation):
        slots.extend([by_code[code]] * allocation[code])
    return slots
