"""Road-network shortest paths for store detour shares.

The edge cost is estimated driving time (minutes) from OSM ``maxspeed`` or a
default free-flow speed for the road's ``highway`` class. Distances in km are
carried along the fastest path so summaries can show both time and length.
"""

from __future__ import annotations

import heapq
import json
import math
from collections import defaultdict
from pathlib import Path

from .geometry import haversine_km

INF = float("inf")

# Free-flow speeds (km/h) used when maxspeed is missing.
DEFAULT_SPEED_KPH = {
    "motorway": 80.0,
    "motorway_link": 50.0,
    "trunk": 60.0,
    "trunk_link": 40.0,
    "primary": 50.0,
    "primary_link": 40.0,
    "secondary": 40.0,
    "secondary_link": 35.0,
    "tertiary": 40.0,
    "tertiary_link": 35.0,
    "unclassified": 30.0,
    "residential": 30.0,
    "living_street": 20.0,
    "service": 20.0,
    "road": 30.0,
}
DRIVABLE = set(DEFAULT_SPEED_KPH) | {"track"}
FALLBACK_AVERAGE_KPH = 30.0


def parse_speed_kph(value) -> float | None:
    """Parse OSM maxspeed values like '50', '50 km/h', or '30 mph'."""
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value) if float(value) > 0 else None
    text = str(value).strip().lower()
    if not text:
        return None
    number = None
    for token in text.replace(",", ".").split():
        try:
            number = float(token)
            break
        except ValueError:
            continue
    if number is None or number <= 0:
        return None
    if "mph" in text:
        number *= 1.609344
    return number


class RoadNetwork:
    """Directed road graph built from a simulator network GeoJSON."""

    def __init__(self, geojson_path: Path):
        data = json.loads(Path(geojson_path).read_text(encoding="utf-8"))
        coords: dict[tuple[float, float], int] = {}
        self.lats: list[float] = []
        self.lons: list[float] = []
        adj: list[list[tuple[int, float, float]]] = []

        def node_id(lon: float, lat: float) -> int:
            key = (round(lon, 7), round(lat, 7))
            index = coords.get(key)
            if index is None:
                index = len(self.lats)
                coords[key] = index
                self.lats.append(key[1])
                self.lons.append(key[0])
                adj.append([])
            return index

        for feature in data.get("features", []):
            geometry = feature.get("geometry") or {}
            if geometry.get("type") != "LineString":
                continue
            props = feature.get("properties") or {}
            highway = str(props.get("highway", "road"))
            if highway not in DRIVABLE:
                continue
            speed = parse_speed_kph(props.get("maxspeed"))
            if speed is None:
                speed = DEFAULT_SPEED_KPH.get(highway, 30.0)
            oneway = str(props.get("oneway", "")).strip().lower()
            reverse_only = oneway in ("-1", "reverse")
            forward_only = oneway in ("yes", "true", "1") and not reverse_only
            points = geometry.get("coordinates") or []
            ids = [node_id(float(p[0]), float(p[1])) for p in points]
            for a, b in zip(ids, ids[1:]):
                if a == b:
                    continue
                length_km = haversine_km(
                    self.lats[a], self.lons[a], self.lats[b], self.lons[b]
                )
                time_min = length_km / speed * 60.0
                if not reverse_only:
                    adj[a].append((b, time_min, length_km))
                if not forward_only:
                    adj[b].append((a, time_min, length_km))

        self.adj = adj
        self.node_count = len(self.lats)
        self.cell = 0.005
        self.grid: dict[tuple[int, int], list[int]] = defaultdict(list)
        for i, (lat, lon) in enumerate(zip(self.lats, self.lons)):
            self.grid[
                (int(math.floor(lon / self.cell)), int(math.floor(lat / self.cell)))
            ].append(i)

    def snap(self, lat: float, lon: float) -> int:
        """Nearest graph node to a coordinate (grid search, mile-ish)."""
        cx = int(math.floor(lon / self.cell))
        cy = int(math.floor(lat / self.cell))
        best: int | None = None
        best_d = INF
        coslat = max(0.1, math.cos(math.radians(lat)))
        for radius in range(0, 24):
            if best is not None:
                # Nearest point outside this ring is at least (radius - 1)
                # cells away; cell size is converted to degrees lat.
                min_deg = max(0.0, radius - 1) * self.cell
                if min_deg * min_deg > best_d:
                    break
            for gx in range(cx - radius, cx + radius + 1):
                for gy in range(cy - radius, cy + radius + 1):
                    if max(abs(gx - cx), abs(gy - cy)) != radius:
                        continue
                    for idx in self.grid.get((gx, gy), ()):
                        d = (
                            ((self.lons[idx] - lon) * coslat) ** 2
                            + (self.lats[idx] - lat) ** 2
                        )
                        if d < best_d:
                            best_d = d
                            best = idx
        if best is None:
            best = min(
                range(self.node_count),
                key=lambda i: ((self.lons[i] - lon) * coslat) ** 2
                + (self.lats[i] - lat) ** 2,
            )
        return best

    def shortest_from(
        self, source: int, targets: set[int] | None = None
    ) -> dict[int, tuple[float, float]]:
        """Shortest travel-time paths from source.

        Returns ``node -> (time_min, length_km)`` along the fastest path. When
        ``targets`` is given, stops as soon as every target is settled.
        """
        wanted = set(targets) if targets is not None else None
        dist: dict[int, float] = {source: 0.0}
        lengths: dict[int, float] = {source: 0.0}
        settled: dict[int, tuple[float, float]] = {}
        heap: list[tuple[float, int]] = [(0.0, source)]
        push = heapq.heappush
        pop = heapq.heappop
        while heap:
            time_min, node = pop(heap)
            if node in settled:
                continue
            settled[node] = (time_min, lengths[node])
            if wanted is not None:
                wanted.discard(node)
                if not wanted:
                    break
            for nxt, edge_time, edge_len in self.adj[node]:
                nd = time_min + edge_time
                if nd < dist.get(nxt, INF):
                    dist[nxt] = nd
                    lengths[nxt] = lengths[node] + edge_len
                    push(heap, (nd, nxt))
        return settled


def load_road_network(path: Path | None) -> RoadNetwork | None:
    if path is None or not Path(path).exists():
        return None
    return RoadNetwork(Path(path))


def straight_detour_km(home: dict, work: dict, store: dict) -> float:
    return max(
        0.0,
        haversine_km(home["lat"], home["lon"], store["lat"], store["lon"])
        + haversine_km(store["lat"], store["lon"], work["lat"], work["lon"])
        - haversine_km(home["lat"], home["lon"], work["lat"], work["lon"]),
    )


def compute_worker_pair_shares(
    network: RoadNetwork,
    worker_pairs: list[dict],
    target: dict,
    competitors: list[dict],
    beta: float,
    detour_gamma: float,
) -> tuple[dict[tuple[str, str], float], dict]:
    """Compute target-store share for every unique (home, work) mesh pair.

    Store attraction uses the existing straight-line home Huff weight; the
    detour factor uses road-network shortest travel time:

        detour_s = t(home -> store_s) + t(store_s -> work) - t(home -> work)
        weight_s = attractiveness_s * exp(-beta * d_straight(home, s))
                   * exp(-detour_gamma * max(0, detour_s))

    All stores (target and competitors) get the same detour penalty.
    ``detour_gamma`` is per minute of road-network detour.
    """
    pairs_by_home: dict[str, list[tuple[str, str]]] = defaultdict(list)
    pair_rows: dict[tuple[str, str], tuple[dict, dict]] = {}
    for chain in worker_pairs:
        home = chain["home"]
        work = chain["work"]
        key = (home["mesh_code"], work["mesh_code"])
        if key not in pair_rows:
            pair_rows[key] = (home, work)
            pairs_by_home[home["mesh_code"]].append(key)

    stores = [target, *competitors]
    store_nodes = [network.snap(s["lat"], s["lon"]) for s in stores]
    work_nodes: dict[str, int] = {}
    for home, work in pair_rows.values():
        code = work["mesh_code"]
        if code not in work_nodes:
            work_nodes[code] = network.snap(work["lat"], work["lon"])
    all_work_nodes = set(work_nodes.values())

    # Fastest store -> work path for each store, computed once.
    store_to_work: list[dict[int, tuple[float, float]]] = []
    for node in store_nodes:
        store_to_work.append(network.shortest_from(node, all_work_nodes))

    shares: dict[tuple[str, str], float] = {}
    target_time_detours: list[float] = []
    target_len_detours: list[float] = []
    all_time_detours: list[float] = []
    all_len_detours: list[float] = []
    fallbacks = 0

    for home_code in sorted(pairs_by_home):
        keys = pairs_by_home[home_code]
        home = pair_rows[keys[0]][0]
        home_node = network.snap(home["lat"], home["lon"])
        targets = set(store_nodes) | {
            work_nodes[pair_rows[key][1]["mesh_code"]] for key in keys
        }
        from_home = network.shortest_from(home_node, targets)
        for key in keys:
            work = pair_rows[key][1]
            w_node = work_nodes[work["mesh_code"]]
            direct = from_home.get(w_node)
            base_weights = [
                float(store.get("attractiveness", 1.0))
                * math.exp(
                    -beta
                    * haversine_km(
                        home["lat"], home["lon"], store["lat"], store["lon"]
                    )
                )
                for store in stores
            ]
            weights = []
            for index, store in enumerate(stores):
                h_to_s = from_home.get(store_nodes[index])
                s_to_w = store_to_work[index].get(w_node)
                if h_to_s is None or s_to_w is None or direct is None:
                    fallbacks += 1
                    detour_km = straight_detour_km(home, work, store)
                    detour_min = detour_km / FALLBACK_AVERAGE_KPH * 60.0
                else:
                    detour_min = max(0.0, h_to_s[0] + s_to_w[0] - direct[0])
                    detour_km = max(0.0, h_to_s[1] + s_to_w[1] - direct[1])
                all_time_detours.append(detour_min)
                all_len_detours.append(detour_km)
                if index == 0:
                    target_time_detours.append(detour_min)
                    target_len_detours.append(detour_km)
                weights.append(
                    base_weights[index] * math.exp(-detour_gamma * detour_min)
                )
            total = sum(weights)
            shares[key] = (weights[0] / total) if total > 0 else 0.0

    stats = {
        "network": "road",
        "metric": "travel_time",
        "detourGammaPerMin": detour_gamma,
        "uniqueWorkerPairs": len(pair_rows),
        "averageTargetDetourMinutes": (
            round(sum(target_time_detours) / len(target_time_detours), 3)
            if target_time_detours
            else 0.0
        ),
        "averageTargetDetourKm": (
            round(sum(target_len_detours) / len(target_len_detours), 3)
            if target_len_detours
            else 0.0
        ),
        "averageAllStoreDetourMinutes": (
            round(sum(all_time_detours) / len(all_time_detours), 3)
            if all_time_detours
            else 0.0
        ),
        "averageAllStoreDetourKm": (
            round(sum(all_len_detours) / len(all_len_detours), 3)
            if all_len_detours
            else 0.0
        ),
        "fallbackStraightLineDetours": fallbacks,
    }
    return shares, stats
