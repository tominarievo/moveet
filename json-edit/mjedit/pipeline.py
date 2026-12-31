"""Orchestrate the json-edit generation pipeline."""

from __future__ import annotations

from pathlib import Path

from .config import load_stores
from .estat import ensure_source_csv, read_age_sex_rows, read_mesh_rows
from .geometry import area_summary
from .od import (
    estimate_worker_od_plan,
    load_map_bbox,
    load_mesh_municipality,
    load_od_csv,
)
from .network import load_road_network
from .paths import (
    DEFAULT_DETOUR_GAMMA_PER_MIN,
    DEFAULT_MAP_META,
    DEFAULT_MESH_MUNICIPALITY_PATH,
    DEFAULT_NETWORK,
    DEFAULT_OD_PATH,
    SOURCES,
)
from .population import (
    annotate_population_rows,
    compute_demand_metrics,
    full_audience_condition,
)
from .reports import write_outputs
from .publish import publish_outputs
from .scenario import build_scenario


def run(args) -> int:
    stores_path = args.stores.resolve()
    config = load_stores(stores_path)
    area = config.area
    target = config.target
    competitors = config.competitors
    huff = config.huff
    excluded_origins = config.excluded
    audience = config.audience
    mode = config.mode

    beta = args.beta if args.beta is not None else float(huff.get("decay_beta_per_km", 0.5))
    if beta < 0:
        raise SystemExit("--beta must be non-negative")
    scale = args.scale if args.scale is not None else config.scale
    if scale <= 0:
        raise SystemExit("--scale must be positive")
    area_meta = area_summary(area)

    data_dir = args.data_dir.resolve()
    out_dir = args.out_dir.resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    population_csv = ensure_source_csv("population", data_dir)
    employees_csv = ensure_source_csv("employees", data_dir)
    pop_rows = read_mesh_rows(population_csv, SOURCES["population"]["field"], area)
    emp_rows = read_mesh_rows(employees_csv, SOURCES["employees"]["field"], area)
    emp_total = sum(r["raw"] for r in emp_rows)

    age_sex = None
    if full_audience_condition(audience) is None:
        age_sex_csv = ensure_source_csv("age_sex", data_dir)
        age_sex = read_age_sex_rows(age_sex_csv, area)
    pop_metrics = annotate_population_rows(pop_rows, age_sex, audience)

    od_path = Path(getattr(args, "commute_od", DEFAULT_OD_PATH))
    mesh_muni_path = Path(
        getattr(args, "mesh_municipality", DEFAULT_MESH_MUNICIPALITY_PATH)
    )
    use_od = (
        not getattr(args, "no_commute_od", False)
        and od_path.exists()
        and mesh_muni_path.exists()
    )
    plan = None
    all_emp_rows = None
    if use_od:
        all_pop_rows = read_mesh_rows(
            population_csv, SOURCES["population"]["field"], None
        )
        all_emp_rows = read_mesh_rows(
            employees_csv, SOURCES["employees"]["field"], None
        )
        mesh_municipality, municipality_names = load_mesh_municipality(
            mesh_muni_path
        )
        od_flows = load_od_csv(od_path)
        map_bbox = load_map_bbox(
            Path(getattr(args, "map_meta", DEFAULT_MAP_META))
        )
        plan = estimate_worker_od_plan(
            home_rows=pop_rows,
            all_pop_rows=all_pop_rows,
            all_emp_rows=all_emp_rows,
            mesh_municipality=mesh_municipality,
            municipality_names=municipality_names,
            od_flows=od_flows,
            map_bbox=map_bbox,
            audience_ratio=pop_metrics["audience_ratio"],
            avg_visit_rate=pop_metrics["avg_visit_rate"],
            scale=scale,
        )

    overrides = None
    if plan is not None:
        eligible_workers_home = plan["workers_home"] * pop_metrics["audience_ratio"]
        nonworker_pop = max(0.0, pop_metrics["eligible_pop_total"] - eligible_workers_home)
        overrides = {
            "eligible_emp_total": plan["eligible_emp_total"],
            "worker_daily_visitors": plan["worker_daily_visitors"],
            "worker_potential": plan["worker_potential"],
            "eligible_workers_home": eligible_workers_home,
            "nonworker_pop": nonworker_pop,
            "home_population": (
                pop_metrics["eligible_pop_total"]
                if args.home_population == "all"
                else nonworker_pop
            ),
            "home_daily_visitors": (
                pop_metrics["daily_visitors_pop_total"]
                if args.home_population == "all"
                else max(
                    0.0,
                    pop_metrics["daily_visitors_pop_total"]
                    - plan["worker_daily_visitors"],
                )
            ),
        }
    demand = compute_demand_metrics(
        pop_rows,
        emp_rows,
        pop_total=pop_metrics["pop_total"],
        emp_total=emp_total,
        audience_ratio=pop_metrics["audience_ratio"],
        avg_visit_rate=pop_metrics["avg_visit_rate"],
        eligible_pop_total=pop_metrics["eligible_pop_total"],
        daily_visitors_pop_total=pop_metrics["daily_visitors_pop_total"],
        home_population=args.home_population,
        scale=scale,
        overrides=overrides,
    )
    demand["emp_meshes"] = len(emp_rows)
    if plan is not None:
        demand["od"] = plan["stats"]

    detour_gamma = (
        args.detour_gamma
        if getattr(args, "detour_gamma", None) is not None
        else float(huff.get("detour_gamma_per_min", DEFAULT_DETOUR_GAMMA_PER_MIN))
    )
    if detour_gamma < 0:
        raise SystemExit("detour gamma must be non-negative")
    road_network = None
    if (
        plan is not None
        and detour_gamma > 0
        and not getattr(args, "no_road_detour", False)
    ):
        network_path = Path(getattr(args, "network", DEFAULT_NETWORK))
        road_network = load_road_network(network_path)
        if road_network is None:
            print(
                f"Warning: road network not found at {network_path}; "
                "worker store choice falls back to straight-line home Huff shares."
            )

    build = build_scenario(
        pop_rows=pop_rows,
        emp_rows=all_emp_rows if all_emp_rows is not None else emp_rows,
        target=target,
        competitors=competitors,
        mode=mode,
        beta=beta,
        scale=scale,
        excluded_origins=excluded_origins,
        args=args,
        demand=demand,
        worker_pairs=plan["worker_pairs"] if plan is not None else None,
        network=road_network,
        detour_gamma=detour_gamma,
    )

    outputs = write_outputs(
        args=args,
        stores_path=stores_path,
        config=config,
        area=area,
        area_meta=area_meta,
        beta=beta,
        scale=scale,
        demand=demand,
        build=build,
        pop_rows=pop_rows,
        out_dir=out_dir,
    )

    published = None
    if not args.no_publish:
        published = publish_outputs(
            args.publish_dir,
            scenario_path=outputs["scenario_path"],
            trips_csv=outputs["trips_csv"],
            shares_csv=outputs["shares_csv"],
            meta_path=outputs["meta_path"],
            summary=outputs["summary"],
        )

    pop_total = demand["pop_total"]
    eligible_pop_total = demand["eligible_pop_total"]
    audience_ratio = demand["audience_ratio"]
    print(
        f"Trade area: {area_meta['label']}; population {pop_total}; "
        f"condition-matched population {eligible_pop_total:.1f} ({audience_ratio:.1%})"
    )
    print(
        f"Worker potential: {demand['worker_potential']}; kept target visits: {build['kept_workers']}; "
        f"car trips: {build['worker_car_trips']}"
    )
    print(
        f"Home potential: {demand['home_potential']}; kept target visits: {build['kept_homes']}; "
        f"car trips: {build['home_car_trips']}"
    )
    print(
        f"Actual visitor estimate: {build['actual_visitors_total']:,.0f}; "
        f"total car trips/vehicles: {build['next_vehicle']}; events: {len(build['events'])}; "
        f"waypoints: {build['total_waypoints']}"
    )
    if build.get("detour"):
        detour = build["detour"]
        print(
            "Road detour: "
            f"gamma={detour['detourGammaPerMin']:g}/min, "
            f"avg target detour={detour['averageTargetDetourMinutes']:g} min "
            f"({detour['averageTargetDetourKm']:g} km), "
            f"fallbacks={detour['fallbackStraightLineDetours']}"
        )
    print(f"Wrote {outputs['scenario_path']}")
    print(f"Wrote {outputs['trips_csv']}")
    print(f"Wrote {outputs['shares_csv']}")
    print(f"Wrote {outputs['meta_path']}")
    print(f"Wrote {outputs['summary_path']}")
    if published:
        print(f"Published launcher: http://localhost:5012/json-edit/ ({published})")
    return 0
