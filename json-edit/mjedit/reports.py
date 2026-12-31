"""Scenario, CSV, Markdown, and summary JSON output."""

from __future__ import annotations

import csv
import datetime
import json
from pathlib import Path

from .geometry import haversine_km
from .paths import DEFAULT_FINAL_DWELL, SOURCES
from .scenario import hhmm, r7


def write_outputs(
    *,
    args,
    stores_path: Path,
    config,
    area: dict,
    area_meta: dict,
    beta: float,
    scale: float,
    demand: dict,
    build: dict,
    pop_rows: list[dict],
    out_dir: Path,
) -> dict:
    target = config.target
    competitors = config.competitors
    audience = config.audience
    mode = config.mode
    excluded_origins = config.excluded

    pop_total = demand["pop_total"]
    emp_total = demand["emp_total"]
    eligible_pop_total = demand["eligible_pop_total"]
    daily_visitors_pop_total = demand["daily_visitors_pop_total"]
    audience_ratio = demand["audience_ratio"]
    avg_visit_rate = demand["avg_visit_rate"]
    eligible_emp_total = demand["eligible_emp_total"]
    worker_daily_visitors = demand["worker_daily_visitors"]
    nonworker_pop = demand["nonworker_pop"]
    home_population = demand["home_population"]
    home_daily_visitors = demand["home_daily_visitors"]
    worker_potential = demand["worker_potential"]
    home_potential = demand["home_potential"]
    od = demand.get("od")
    eligible_emp_label = "estimated by the trade area's eligible population share"
    od_meta_note = ""
    if od:
        eligible_emp_label = "estimated from commute OD and the audience share for routable workplaces"
        od_meta_note = (
            "\n- Commute OD estimate (e-Stat 2020 Census table 3, 15歳以上就業者): "
            f"workers living in trade area **{od.get('workersLivingInTradeArea', 0):,.1f}**, "
            f"with routable workplace mesh **{od.get('workersWithRoutableWorkplace', 0):,.1f}**, "
            f"outside map **{od.get('workersOutsideMap', 0):,.1f}**, "
            f"outside Toyama **{od.get('workersOutsideToyama', 0):,.1f}**"
        )
    worker_pairing_note = (
        "- Worker home meshes are synthetic: e-Stat has no worker-to-home link. Home meshes are allocated\n"
        "  proportional to the **condition-matched** nighttime population (Hamilton) and paired with workplace slots with seeded shuffle.\n"
        "  The target share for worker chains is evaluated at the assigned **home** mesh (not workplace)."
    )
    if od:
        worker_share_note = (
            "  The target share for worker chains is evaluated at the estimated **home** mesh "
            "with a road-network detour factor for home -> store -> workplace."
            if build.get("detour")
            else "  The target share for worker chains is evaluated at the estimated **home** mesh."
        )
        worker_pairing_note = (
            "- Worker OD is estimated from e-Stat 2020 Census municipality commute OD (table 3, 15歳以上就業者)\n"
            "  disaggregated to 500m mesh pairs: home meshes by nighttime/audience population within each residence municipality,\n"
            "  workplace meshes by T001163 employee counts within each workplace municipality. Only workplace meshes whose\n"
            "  centers are inside the simulator map bbox are kept; workers outside the map or Toyama are reported and excluded.\n"
            + worker_share_note
        )

    scenario = build["scenario"]
    events = build["events"]
    records = build["records"]
    shares = build["shares"]
    worker_home_alloc = build["worker_home_alloc"]
    home_trip_alloc = build["home_trip_alloc"]
    kept_worker_by_home = build["kept_worker_by_home"]
    kept_home_by_home = build["kept_home_by_home"]
    car_worker_by_home = build["car_worker_by_home"]
    car_home_by_home = build["car_home_by_home"]
    kept_workers = build["kept_workers"]
    kept_homes = build["kept_homes"]
    worker_car_trips = build["worker_car_trips"]
    home_car_trips = build["home_car_trips"]
    total_waypoints = build["total_waypoints"]
    next_vehicle = build["next_vehicle"]
    worker_share_avg = build["worker_share_avg"]
    home_share_avg = build["home_share_avg"]
    actual_worker_visitors = build["actual_worker_visitors"]
    actual_home_visitors = build["actual_home_visitors"]
    actual_visitors_total = build["actual_visitors_total"]
    duration = build["duration"]
    detour = build.get("detour")
    detour_setup_line = ""
    detour_share_note = ""
    worker_share_label = "assigned home-work pairs" if detour else "assigned homes"
    if detour:
        detour_setup_line = (
            f"\n- Road-network detour factor for worker store choice: `gamma = "
            f"{detour['detourGammaPerMin']:g} / min` on road-network travel time "
            f"(average target detour {detour['averageTargetDetourMinutes']:g} min / "
            f"{detour['averageTargetDetourKm']:g} km over "
            f"{detour['uniqueWorkerPairs']} home-work pairs; "
            f"fallbacks {detour['fallbackStraightLineDetours']})"
        )
        detour_share_note = (
            "\nWorker chains multiply every store weight by "
            "`exp(-gamma * max(0, t(home->store) + t(store->work) - t(home->work)))` "
            "using road-network shortest travel times (minutes). Home round trips use the "
            "home-mesh share above without a detour factor."
        )

    scenario_path = out_dir / f"{args.name}.json"
    scenario_path.write_text(
        json.dumps(scenario, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
        newline="\n",
    )

    trips_csv = out_dir / f"{args.name}-trips.csv"
    with open(trips_csv, "w", newline="\n", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(records[0].keys()))
        writer.writeheader()
        writer.writerows(records)

    shares_csv = out_dir / f"{args.name}-shares.csv"
    with open(shares_csv, "w", newline="\n", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow([
            "mesh_code", "lat", "lon", "distance_to_target_km",
            "population", "eligible_population", "daily_visitors", "target_share",
            "worker_home_potential", "worker_home_kept", "worker_car_trips",
            "home_trip_potential", "home_trip_kept", "home_car_trips",
        ])
        for row in pop_rows:
            code = row["mesh_code"]
            distance_to_target = haversine_km(
                target["lat"], target["lon"], row["lat"], row["lon"]
            )
            writer.writerow([
                code, r7(row["lat"]), r7(row["lon"]),
                f"{distance_to_target:.3f}",
                row["population_total"], f"{row['eligible_population']:.1f}",
                f"{row['daily_visitors']:.1f}",
                f"{shares[code]:.6f}",
                worker_home_alloc[code], kept_worker_by_home.get(code, 0),
                car_worker_by_home.get(code, 0),
                home_trip_alloc[code], kept_home_by_home.get(code, 0),
                car_home_by_home.get(code, 0),
            ])

    excluded_note = (
        "- Excluded origin meshes (unroutable in this map): "
        + ", ".join(f"`{code}`" for code in sorted(excluded_origins))
        + "."
        if excluded_origins
        else ""
    )
    competitor_lines = "\n".join(
        f"| `{c.get('id', '')}` | {c.get('name', '')} | {c['lat']}, {c['lon']} | {c.get('attractiveness', 1.0)} |"
        for c in competitors
    ) or "| — | 競合店なし | — | — |"
    if area["type"] == "radius":
        area_line = (
            f"centre `{area['center_lat']}, {area['center_lon']}`, "
            f"radius **{float(area['radius_km']):g} km** (mesh centres inside circle)"
        )
    else:
        area_line = (
            f"**{area_meta['label']}** (mesh population and employees weighted by "
            "polygon overlap area; uniform density within each mesh; overlaps counted once)"
        )
    sex_labels = {"all": "all", "male": "male", "female": "female"}
    audience_desc = "; ".join(
        f"age {condition['age_min']}–{condition['age_max']}, "
        f"sex {sex_labels[condition['sex']]}, daily visit rate {condition['daily_visit_rate']:g}"
        for condition in audience
    )
    worker_start = int(round(args.worker_start_hour * 3600))
    worker_end = int(round(args.worker_end_hour * 3600))
    home_start = int(round(args.home_start_hour * 3600))
    home_end = int(round(args.home_end_hour * 3600))
    scenario_start = int(round(args.scenario_start_hour * 3600))
    emp_factor = scale
    home_factor = scale
    meta = f"""# Toyama 5 km workplace -> store -> home (separate experiment folder)

Generated by `json-edit/generate.py`. The tool and all outputs live in this folder;
no simulator or UI source files are changed.

## Setup

- Trade area: {area_line}
- Condition-matched population in trade area: **{eligible_pop_total:,.1f}** of **{pop_total:,}** total ({audience_ratio:.1%}); estimated daily visitors **{daily_visitors_pop_total:,.1f}** (average rate {avg_visit_rate:.6g})
- Audience conditions (OR): {audience_desc}
- Mode: car share **{mode['car_share']:.6g}**
- Target store: **{target.get('name', 'target')}** (`{target['lat']}, {target['lon']}`, attractiveness {target.get('attractiveness')})
- Huff distance decay: `beta = {beta:g} / km` (weight = attractiveness * exp(-beta * distance_km)){detour_setup_line}
- Competition setup: `{stores_path.name}` — edit this JSON and rerun to change stores/attractiveness/beta
- Base scale: **1:{scale:g}**; seed `{args.seed}`

### Competitors used

| id | name | lat, lon | attractiveness |
|---|---|---|---|
{competitor_lines}

## Inputs

- Population: {SOURCES["population"]["label"]} `{SOURCES["population"]["field"]}` ({SOURCES["population"]["field_label"]})
  — **{pop_total:,}** in {len(pop_rows)} meshes; {SOURCES["population"]["url"]}
- Age/sex: {SOURCES["age_sex"]["label"]} (5-year bands by sex, used when the audience is filtered)
  — {SOURCES["age_sex"]["url"]}
- Eligible population in trade area (audience OR filter): **{eligible_pop_total:,.1f}** ({audience_ratio:.1%} of population)
- Estimated daily visitors before Huff share: **{daily_visitors_pop_total:,.1f}** (average rate {avg_visit_rate:.6g})
- Employees: {SOURCES["employees"]["label"]} `{SOURCES["employees"]["field"]}` ({SOURCES["employees"]["field_label"]})
  — **{emp_total:,}** in {demand["emp_meshes"]} meshes; {SOURCES["employees"]["url"]}
- Eligible employees ({eligible_emp_label}): **{eligible_emp_total:,.1f}**; daily visitors **{worker_daily_visitors:,.1f}**{od_meta_note}
- Attribution: 政府統計の総合窓口(e-Stat)「令和2年国勢調査」「令和3年経済センサス‐活動調査」を加工して作成。

## Store-choice share (varies by home mesh)

For each home mesh `h`:
`P(h) = w_target(h) / (w_target(h) + sum_competitors w_c(h))`, with `w = attractiveness * exp(-beta * distance)`.{detour_share_note}

- Worker potential chains: **{worker_potential}** (from eligible employees {eligible_emp_total:,.1f} × average daily visit rate {avg_visit_rate:g} = {worker_daily_visitors:,.1f} visitors/day; {emp_factor:.4f} visitors/trip at 1:{scale:g})
  - average target share over {worker_share_label}: **{worker_share_avg:.4f}**
  - kept (target-store visits at 1:{scale:g}): **{kept_workers}** chains
  - approximate actual store visitors represented: **{actual_worker_visitors:,.0f}** employees
  - car trips simulated (car share {mode['car_share']:g}): **{worker_car_trips}** vehicles
- Home-based potential trips ({args.home_population}; eligible population {home_population:,.1f}; daily visitors {home_daily_visitors:,.1f}): **{home_potential}**
  - average target share over home meshes: **{home_share_avg:.4f}**
  - kept (target-store visits at 1:{scale:g}): **{kept_homes}** round trips
  - approximate actual store visitors represented: **{actual_home_visitors:,.1f}** residents
  - car trips simulated (car share {mode['car_share']:g}): **{home_car_trips}** vehicles
- Total kept target-store visits at 1:{scale:g}: **{kept_workers + kept_homes}**; actual visitors **{actual_visitors_total:,.1f}**; simulated car trips **{next_vehicle}**
  Hidden share reductions and per-mesh car trips are in `{args.name}-shares.csv` (per mesh population, share, potential, kept and car trips).

Because the target share is applied to all potential trips, changing competitors or `beta` changes
the number and spatial mix of generated trips. Only people choosing the target store are simulated;
those choosing competitors are not generated (their demand is outside this target-store scenario).

## Assumptions

{worker_pairing_note}
- Age/sex filtering uses the 500m mesh 5-year age/sex table. Employees have no age/sex breakdown in
  the 500m economic census mesh, so the trade area's condition-matched share of residents is applied
  to employee totals as a proxy.
- Audience conditions are combined with OR. When a person matches several conditions, the highest
  `daily_visit_rate` among them is used. The average eligible visit rate is applied to employees and
  home residents before the Huff share; it is the share visiting the store category per day.
- `mode.car_share` samples target-store visits into simulated car trips. Visitors who do not drive
  remain in the visitor estimate but are not turned into scenario vehicles.
- `home_population = nonworkers` means eligible residents minus estimated eligible employees (`{nonworker_pop:,.1f}` people); use
  `--home-population all` to generate home round trips from the full eligible population instead.
- Home round trips are `home -> store -> home`; worker chains are `workplace -> store -> home`.
  Store dwell = {args.store_dwell_seconds}s, final home dwell = {DEFAULT_FINAL_DWELL}s.
- Departure windows: workers {hhmm(worker_start)}–{hhmm(worker_end)}, home trips {hhmm(home_start)}–{hhmm(home_end)}.
  Scenario clock starts at {hhmm(scenario_start)} (`at=0`); duration {duration}s (ends {hhmm(scenario_start + duration)}).
- One car per kept trip, moved by `relocate_vehicle` + `dispatch` waypoints `[Store, Home]`.
  No Moveet jobs are created. Vehicles end at home and stay there with `IDLE_VEHICLES=hold`.
- Traffic scale: `trafficModel = realistic` and `vehicleWeight = {scale:g}`, so each simulated car
  takes the road space, headway and queue weight of {scale:g} real cars, and consumes {scale:g}
  vehicles' share of signal green time. Congestion (speeds, queues, road delays) is therefore meant
  to be comparable across sampled scales and to the unscaled demand.
{excluded_note}
- Competitor locations in the default `stores.json` are OSM `shop=supermarket` POIs in the
  `toyama-5km` map; they are placeholder competitors, not a verified business dataset.
  Edit `stores.json` to use your own target/competitor list.

## Outputs

- `{args.name}.json` — scenario ({len(events)} events, {total_waypoints} dispatch waypoints, {next_vehicle} cars)
- `{args.name}-trips.csv` — every kept trip (vehicle, sector, workplace/home meshes, time, route)
- `{args.name}-shares.csv` — per-mesh population, eligible population, target share, potential, kept visits and car trips
- `{args.name}-summary.json` — compact counts/metadata for the launcher page
- `{args.name}.meta.md` — this file

By default the tool also publishes the static launcher page and data copies to
`apps/ui/public/json-edit/`:

**http://localhost:5012/json-edit/**

The page shows the generated counts and competitors and has buttons to load the scenario,
start it Live (1x or 3600x), or run it Repeatable. Pass `--no-publish` to skip this copy.

## Run

From the repo root (CLI accepts the JSON path directly; the file does not need to be copied into
`apps/simulator/data/scenarios` for headless runs):

```bash
# Node.js 26
IDLE_VEHICLES=hold npm run scenario -w @moveet/simulator -- \\
  "$PWD/json-edit/out/{args.name}.json" \\
  --network data/maps/toyama-5km/network.geojson --vehicles 0 --seed 1
```

For the browser launcher, open the URL above after the UI dev server is running. The launcher's
Live buttons reset the live simulation to 0 vehicles before loading/starting the scenario.

Re-generate after editing `stores.json`:

```bash
python json-edit/generate.py
```
"""
    meta_path = out_dir / f"{args.name}.meta.md"
    meta_path.write_text(meta, encoding="utf-8", newline="\n")

    summary = {
        "generatedAt": datetime.datetime.now().isoformat(timespec="seconds"),
        "name": scenario["name"],
        "duration": duration,
        "scenarioStartHour": args.scenario_start_hour,
        "scale": scale,
        "seed": args.seed,
        "beta": beta,
        "area": area_meta,
        "tradeArea": area_meta,
        "audience": audience,
        "mode": mode,
        "populationInArea": pop_total,
        "eligiblePopulation": round(eligible_pop_total),
        "eligibleShare": round(audience_ratio, 6),
        "estimatedDailyVisitors": round(daily_visitors_pop_total),
        "averageVisitRate": round(avg_visit_rate, 6),
        "eligibleEmployees": round(eligible_emp_total),
        "eligibleHomePopulation": round(home_population),
        "targetStore": {
            "id": target.get("id", "target"),
            "name": target.get("name", "target"),
            "lat": target["lat"],
            "lon": target["lon"],
            "attractiveness": target.get("attractiveness", 1.0),
        },
        "competitors": [
            {
                "id": c.get("id", ""),
                "name": c.get("name", ""),
                "lat": c["lat"],
                "lon": c["lon"],
                "attractiveness": c.get("attractiveness", 1.0),
                "distanceKm": round(haversine_km(target["lat"], target["lon"], c["lat"], c["lon"]), 3),
            }
            for c in competitors
        ],
        "homePopulation": args.home_population,
        "counts": {
            "workerPotential": worker_potential,
            "workerKept": kept_workers,
            "workerCarTrips": worker_car_trips,
            "homePotential": home_potential,
            "homeKept": kept_homes,
            "homeCarTrips": home_car_trips,
            "totalKept": kept_workers + kept_homes,
            "vehicles": next_vehicle,
            "events": len(events),
            "waypoints": total_waypoints,
            "populationTotal": pop_total,
            "eligiblePopulation": round(eligible_pop_total),
            "employeeTotal": emp_total,
            "eligibleEmployeeTotal": round(eligible_emp_total),
            "homePopulationEligible": round(home_population),
            "populationMeshes": len(pop_rows),
            "employeeMeshes": demand["emp_meshes"],
        },
        "shares": {
            "workerAverage": round(worker_share_avg, 6),
            "homeAverage": round(home_share_avg, 6),
            "min": round(min(shares.values()), 6) if shares else 0,
            "max": round(max(shares.values()), 6) if shares else 0,
        },
        "actualVisitorsEstimate": {
            "workers": round(actual_worker_visitors),
            "homeResidents": round(actual_home_visitors),
            "total": round(actual_visitors_total),
            "workersCar": round(worker_car_trips * scale),
            "homeCar": round(home_car_trips * scale),
            "carVisitorsTotal": round(next_vehicle * scale),
        },
        "files": {
            "scenario": "./data/scenario.json",
            "trips": "./data/trips.csv",
            "shares": "./data/shares.csv",
            "meta": "./data/meta.md",
        },
    }
    if od:
        summary["commuteOd"] = od
    if detour:
        summary["detour"] = detour
    summary_path = out_dir / f"{args.name}-summary.json"
    summary_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    return {
        "scenario_path": scenario_path,
        "trips_csv": trips_csv,
        "shares_csv": shares_csv,
        "meta_path": meta_path,
        "summary_path": summary_path,
        "summary": summary,
    }
