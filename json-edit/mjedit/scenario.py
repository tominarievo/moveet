"""Trip allocation, Huff sampling, scheduling, and event generation."""

from __future__ import annotations

import math
import random
from collections import defaultdict

from .huff import huff_share
from .network import compute_worker_pair_shares
from .paths import DEFAULT_FINAL_DWELL
from .population import expand_slots, hamilton_allocate


def r7(value: float) -> float:
    return round(value, 7)


def hhmm(seconds: int) -> str:
    h = seconds // 3600
    m = (seconds % 3600) // 60
    return f"{h:02d}:{m:02d}"


def spread_schedule(
    items: list[dict],
    start_clock_seconds: int,
    end_clock_seconds: int,
    rng: random.Random,
) -> list[tuple[int, dict]]:
    ordered = list(items)
    rng.shuffle(ordered)
    n = len(ordered)
    if n == 0:
        return []
    span = end_clock_seconds - start_clock_seconds
    result = []
    for i, item in enumerate(ordered):
        clock = start_clock_seconds + int(round((i + 0.5) * span / n))
        result.append((clock, item))
    return result


def select_by_share(
    items: list[dict],
    code_of,
    shares: dict[str, float],
    rng: random.Random,
) -> tuple[list[dict], dict[str, int], int]:
    """Keep each group in proportion to its home-mesh target-store share.

    Uses deterministic largest-remainder rounding of group expectations, then
    draws the kept items within each home mesh with the seeded RNG. The same
    home share applies to every item in a mesh; only the count is rounded.
    """
    groups: dict[str, list[dict]] = defaultdict(list)
    for item in items:
        groups[code_of(item)].append(item)
    if not groups:
        return [], {}, 0
    expected_total = sum(len(g) * shares[code] for code, g in groups.items())
    target_total = int(math.floor(expected_total + 0.5))
    kept_counts: dict[str, int] = {}
    remainders = []
    base_sum = 0
    for code in sorted(groups):
        n = len(groups[code])
        expected = n * shares[code]
        base = min(n, int(math.floor(expected)))
        kept_counts[code] = base
        base_sum += base
        remainders.append((expected - base, code, n - base))
    extras = max(0, target_total - base_sum)
    remainders.sort(key=lambda x: (-x[0], x[1]))
    for _rem, code, room in remainders:
        if extras <= 0:
            break
        if room > 0:
            kept_counts[code] += 1
            extras -= 1
    # If rounding somehow left extras (all groups at cap), leave them out.
    kept: list[dict] = []
    for code in sorted(groups):
        group = groups[code]
        k = kept_counts.get(code, 0)
        if k <= 0:
            continue
        if k >= len(group):
            kept.extend(group)
        else:
            kept.extend(rng.sample(group, k))
    kept_total = sum(kept_counts.values())
    return kept, kept_counts, kept_total


def sample_by_item_share(
    items: list[dict],
    group_of,
    share_of,
    rng: random.Random,
) -> list[dict]:
    """Keep each item with a probability equal to its own target-store share.

    For shares that differ from item to item, where ``select_by_share`` would
    see groups of one and its remainder rounding would always keep the items
    with the highest shares. Systematic sampling instead: the items are laid
    end to end, each as long as its share, and one is kept wherever a grid of
    step 1 with a random offset hits it. With the items sorted by group, the
    kept count of every group is within one of its expectation, and the total
    is the expected total rounded down or up.
    """
    groups: dict[str, list[dict]] = defaultdict(list)
    for item in items:
        groups[group_of(item)].append(item)
    kept: list[dict] = []
    position = rng.random()
    for code in sorted(groups):
        group = groups[code]
        rng.shuffle(group)
        for item in group:
            following = position + share_of(item)
            if math.floor(following) > math.floor(position):
                kept.append(item)
            position = following
    return kept


def build_scenario(
    *,
    pop_rows: list[dict],
    emp_rows: list[dict],
    target: dict,
    competitors: list[dict],
    mode: dict,
    beta: float,
    scale: float,
    excluded_origins: set[str],
    args,
    demand: dict,
    worker_pairs: list[dict] | None = None,
    network=None,
    detour_gamma: float = 0.0,
) -> dict:
    worker_potential = demand["worker_potential"]
    home_potential = demand["home_potential"]

    # Target-store share for every home mesh, from the Huff model.
    shares: dict[str, float] = {}
    for row in pop_rows:
        shares[row["mesh_code"]] = huff_share(
            row["lat"], row["lon"], target, competitors, beta
        )
    worker_shares = shares
    worker_code_of = lambda c: c["home"]["mesh_code"]
    detour_stats = None
    if worker_pairs is not None and network is not None and detour_gamma > 0:
        worker_shares, detour_stats = compute_worker_pair_shares(
            network, worker_pairs, target, competitors, beta, detour_gamma
        )
        worker_code_of = lambda c: (
            c["home"]["mesh_code"],
            c["work"]["mesh_code"],
        )

    home_trip_alloc = hamilton_allocate(home_potential, pop_rows)
    home_trip_slots = expand_slots(pop_rows, home_trip_alloc)
    rng = random.Random(args.seed)
    if worker_pairs is not None:
        # OD-derived worker pairs are already allocated to (home, workplace) meshes.
        all_chains = list(worker_pairs)
        worker_home_alloc = {row["mesh_code"]: 0 for row in pop_rows}
        work_alloc: dict[str, int] = {}
        for chain in all_chains:
            home_code = chain["home"]["mesh_code"]
            work_code = chain["work"]["mesh_code"]
            worker_home_alloc[home_code] = worker_home_alloc.get(home_code, 0) + 1
            work_alloc[work_code] = work_alloc.get(work_code, 0) + 1
        rng.shuffle(all_chains)
    else:
        # Legacy synthetic allocation: independent workplace/home marginals + shuffle.
        work_alloc = hamilton_allocate(worker_potential, emp_rows)
        worker_home_alloc = hamilton_allocate(worker_potential, pop_rows)
        work_slots = expand_slots(emp_rows, work_alloc)
        worker_home_slots = expand_slots(pop_rows, worker_home_alloc)
        rng.shuffle(worker_home_slots)
        all_chains = [
            {"work": work, "home": home}
            for work, home in zip(work_slots, worker_home_slots)
        ]

    # Apply the store-choice target share and keep only trips choosing it.
    if detour_stats is not None:
        # The share depends on the (home, workplace) pair, and nearly every
        # pair occurs once.
        kept_chains = sample_by_item_share(
            all_chains,
            lambda c: c["home"]["mesh_code"],
            lambda c: worker_shares[worker_code_of(c)],
            rng,
        )
    else:
        kept_chains, _, _ = select_by_share(
            all_chains, worker_code_of, worker_shares, rng
        )
    kept_home_trips, _, _ = select_by_share(
        home_trip_slots, lambda r: r["mesh_code"], shares, rng
    )
    if excluded_origins:
        kept_chains = [
            c for c in kept_chains if c["work"]["mesh_code"] not in excluded_origins
        ]
        kept_home_trips = [
            r for r in kept_home_trips if r["mesh_code"] not in excluded_origins
        ]
    kept_workers = len(kept_chains)
    kept_homes = len(kept_home_trips)
    if kept_workers + kept_homes == 0:
        raise SystemExit(
            "No trips chose the target store at this beta/attractiveness. "
            "Lower --beta or raise the target store's attractiveness in stores.json."
        )

    # Only the share arriving by car becomes scenario vehicles.
    car_shares = {row["mesh_code"]: mode["car_share"] for row in pop_rows}
    car_chains, _, _ = select_by_share(
        kept_chains, lambda c: c["home"]["mesh_code"], car_shares, rng
    )
    car_home_trips, _, _ = select_by_share(
        kept_home_trips, lambda r: r["mesh_code"], car_shares, rng
    )
    worker_car_trips = len(car_chains)
    home_car_trips = len(car_home_trips)
    if worker_car_trips + home_car_trips == 0:
        raise SystemExit(
            "No car trips generated; raise mode.car_share or audience.daily_visit_rate"
        )

    scenario_start = int(round(args.scenario_start_hour * 3600))
    duration = int(round(args.duration_hours * 3600))
    worker_start = int(round(args.worker_start_hour * 3600))
    worker_end = int(round(args.worker_end_hour * 3600))
    home_start = int(round(args.home_start_hour * 3600))
    home_end = int(round(args.home_end_hour * 3600))
    if worker_car_trips and worker_end <= worker_start:
        raise SystemExit("--worker-end-hour must be after --worker-start-hour")
    if home_car_trips and home_end <= home_start:
        raise SystemExit("--home-end-hour must be after --home-start-hour")
    scenario_end = scenario_start + duration
    if worker_car_trips and (worker_start < scenario_start or worker_end > scenario_end):
        raise SystemExit("Worker departure window is outside the scenario duration")
    if home_car_trips and (home_start < scenario_start or home_end > scenario_end):
        raise SystemExit("Home departure window is outside the scenario duration")

    worker_schedule = spread_schedule(car_chains, worker_start, worker_end, rng)
    home_schedule = spread_schedule(car_home_trips, home_start, home_end, rng)

    events: list[dict] = []
    records: list[dict] = []
    next_vehicle = 0

    def add_trip(clock: int, origin: dict, home: dict, sector: str, route: str) -> None:
        nonlocal next_vehicle
        vehicle_id = f"scenario-{next_vehicle}"
        next_vehicle += 1
        at = clock - scenario_start
        events.append({
            "at": at,
            "action": {"type": "spawn_vehicles", "count": 1, "vehicleTypes": {"car": 1}},
        })
        events.append({
            "at": at,
            "action": {
                "type": "relocate_vehicle",
                "vehicleId": vehicle_id,
                "position": [r7(origin["lat"]), r7(origin["lon"])],
            },
        })
        waypoints = [
            {
                "lat": r7(target["lat"]),
                "lng": r7(target["lon"]),
                "dwellTime": args.store_dwell_seconds,
                "label": "Store",
            },
            {
                "lat": r7(home["lat"]),
                "lng": r7(home["lon"]),
                "dwellTime": DEFAULT_FINAL_DWELL,
                "label": f"Home mesh {home['mesh_code']}",
            },
        ]
        events.append({
            "at": at,
            "action": {"type": "dispatch", "vehicleId": vehicle_id, "waypoints": waypoints},
        })
        records.append({
            "vehicle_id": vehicle_id,
            "sector": sector,
            "scenario_at_seconds": at,
            "depart_clock": hhmm(clock),
            "origin_mesh": origin["mesh_code"],
            "origin_lat": r7(origin["lat"]),
            "origin_lon": r7(origin["lon"]),
            "home_mesh": home["mesh_code"],
            "home_lat": r7(home["lat"]),
            "home_lon": r7(home["lon"]),
            "route": route,
            "waypoints_dispatched": len(waypoints),
        })

    trip_specs = []
    for clock, chain in worker_schedule:
        trip_specs.append({
            "clock": clock,
            "origin": chain["work"],
            "home": chain["home"],
            "sector": "worker_chain",
            "route": "workplace->store->home",
        })
    for clock, home in home_schedule:
        trip_specs.append({
            "clock": clock,
            "origin": home,
            "home": home,
            "sector": "home_roundtrip",
            "route": "home->store->home",
        })
    trip_specs.sort(key=lambda spec: spec["clock"])
    kept_worker_by_home: dict[str, int] = defaultdict(int)
    kept_home_by_home: dict[str, int] = defaultdict(int)
    car_worker_by_home: dict[str, int] = defaultdict(int)
    car_home_by_home: dict[str, int] = defaultdict(int)
    for chain in kept_chains:
        kept_worker_by_home[chain["home"]["mesh_code"]] += 1
    for slot in kept_home_trips:
        kept_home_by_home[slot["mesh_code"]] += 1
    for chain in car_chains:
        car_worker_by_home[chain["home"]["mesh_code"]] += 1
    for slot in car_home_trips:
        car_home_by_home[slot["mesh_code"]] += 1
    for spec in trip_specs:
        add_trip(spec["clock"], spec["origin"], spec["home"], spec["sector"], spec["route"])

    events.sort(key=lambda e: e["at"])
    spawned = 0
    for e in events:
        action = e["action"]
        if action["type"] == "spawn_vehicles":
            spawned += action["count"]
        elif action["type"] in ("relocate_vehicle", "dispatch"):
            vid = action["vehicleId"]
            assert int(vid.split("-")[1]) < spawned, f"Bad vehicle reference {vid} at {e['at']}"

    total_waypoints = sum(
        len(e["action"]["waypoints"])
        for e in events
        if e["action"]["type"] == "dispatch"
    )
    if detour_stats is not None:
        worker_share_avg = (
            sum(worker_shares[worker_code_of(chain)] for chain in all_chains)
            / len(all_chains)
            if all_chains
            else 0.0
        )
    else:
        worker_share_avg = (
            sum(worker_home_alloc[c] * shares[c] for c in shares) / worker_potential
            if worker_potential else 0.0
        )
    home_share_avg = (
        sum(home_trip_alloc[c] * shares[c] for c in shares) / home_potential
        if home_potential else 0.0
    )
    # Every sampled trip represents `scale` actual visitors; daily_visit_rate is
    # already applied when building the potential pools above.
    actual_worker_visitors = kept_workers * scale
    actual_home_visitors = kept_homes * scale
    actual_visitors_total = actual_worker_visitors + actual_home_visitors

    detour_note = ""
    if detour_stats is not None:
        detour_note = (
            " Worker chains also apply a road-network detour factor "
            f"exp(-{detour_gamma:g} * detour_minutes) to every store."
        )
    scenario = {
        "name": f"Toyama 5km workplace->store->home + home round trips (1:{scale:g}, Huff share)",
        "description": (
            "Synthetic trips from e-Stat 500m meshes choosing a target store against competitors "
            "using a Huff distance-decay share at each home mesh. Worker chains go workplace mesh -> "
            "store -> home mesh; other residents go home mesh -> store -> home mesh."
            f"{detour_note} "
            f"Only trips choosing the target store are generated. Scaled 1:{scale:g}; one car per trip; "
            "cars stop at home under IDLE_VEHICLES=hold. See toyama-work-store-home.meta.md, "
            "-trips.csv and -shares.csv for assumptions, competitors and per-mesh shares."
        ),
        "city": "Toyama",
        "duration": duration,
        "trafficModel": "realistic",
        # Each simulated car stands for `scale` real cars in the traffic model,
        # so congestion does not shrink with the 1:scale sampling.
        "vehicleWeight": scale,
        "events": events,
        "assertions": [
            {
                "type": "fleet_avg_speed",
                "atLeastKph": 10,
                "label": "vehicles keep moving (fleet average >= 10 km/h)",
            }
        ],
    }
    return {
        "scenario": scenario,
        "events": events,
        "records": records,
        "shares": shares,
        "work_alloc": work_alloc,
        "worker_home_alloc": worker_home_alloc,
        "home_trip_alloc": home_trip_alloc,
        "kept_worker_by_home": kept_worker_by_home,
        "kept_home_by_home": kept_home_by_home,
        "car_worker_by_home": car_worker_by_home,
        "car_home_by_home": car_home_by_home,
        "kept_workers": kept_workers,
        "kept_homes": kept_homes,
        "worker_car_trips": worker_car_trips,
        "home_car_trips": home_car_trips,
        "total_waypoints": total_waypoints,
        "next_vehicle": next_vehicle,
        "worker_share_avg": worker_share_avg,
        "home_share_avg": home_share_avg,
        "actual_worker_visitors": actual_worker_visitors,
        "actual_home_visitors": actual_home_visitors,
        "actual_visitors_total": actual_visitors_total,
        "duration": duration,
        "detour": detour_stats,
        "worker_shares": worker_shares if detour_stats is not None else None,
    }
