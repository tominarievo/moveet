"""Geometric normalization and containment helpers."""

from __future__ import annotations

import math


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0088
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = p2 - p1
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def point_in_ring(lon: float, lat: float, ring: list[list[float]]) -> bool:
    """Ray-casting test on one GeoJSON linear ring ([lon, lat] points)."""
    if len(ring) < 3:
        return False
    inside = False
    xj, yj = ring[-1][0], ring[-1][1]
    for point in ring:
        xi, yi = point[0], point[1]
        if (yi > lat) != (yj > lat):
            cross = (xj - xi) * (lat - yi) / (yj - yi) + xi
            if lon < cross:
                inside = not inside
        xj, yj = xi, yi
    return inside


def point_in_polygon(lon: float, lat: float, rings: list) -> bool:
    """Inside the exterior ring and outside every hole."""
    if not rings or not point_in_ring(lon, lat, rings[0]):
        return False
    return not any(point_in_ring(lon, lat, hole) for hole in rings[1:])


def normalize_geometry(geom: object, source: str) -> dict:
    if not isinstance(geom, dict):
        raise SystemExit(f"Trade area geometry in {source} must be a GeoJSON object")
    kind = geom.get("type")
    if kind == "Feature":
        return normalize_geometry(geom.get("geometry"), source)
    if kind == "FeatureCollection":
        polygons = []
        for feature in geom.get("features") or []:
            child = normalize_geometry(feature, source)
            if child["type"] == "Polygon":
                polygons.append(child["coordinates"])
            else:
                polygons.extend(child["coordinates"])
        if not polygons:
            raise SystemExit(f"FeatureCollection in {source} has no Polygon/MultiPolygon")
        return {"type": "MultiPolygon", "coordinates": polygons}
    if kind == "Polygon":
        rings = geom.get("coordinates")
        if not isinstance(rings, list) or not rings:
            raise SystemExit(f"Polygon in {source} has no coordinates")
        for ring in rings:
            if not isinstance(ring, list) or len(ring) < 3:
                raise SystemExit(f"Polygon ring in {source} needs at least 3 points")
            for point in ring:
                if (
                    not isinstance(point, (list, tuple))
                    or len(point) < 2
                    or not isinstance(point[0], (int, float))
                    or not isinstance(point[1], (int, float))
                ):
                    raise SystemExit(f"Polygon point in {source} must be [lon, lat]")
        return {"type": "Polygon", "coordinates": rings}
    if kind == "MultiPolygon":
        polygons = geom.get("coordinates")
        if not isinstance(polygons, list) or not polygons:
            raise SystemExit(f"MultiPolygon in {source} has no coordinates")
        for polygon in polygons:
            normalize_geometry({"type": "Polygon", "coordinates": polygon}, source)
        return {"type": "MultiPolygon", "coordinates": polygons}
    raise SystemExit(
        f"Unsupported trade area geometry {kind!r} in {source}; "
        "use Polygon, MultiPolygon, Feature or FeatureCollection"
    )


def area_contains(area: dict, lat: float, lon: float) -> bool:
    if area["type"] == "radius":
        return (
            haversine_km(
                float(area["center_lat"]), float(area["center_lon"]), lat, lon
            )
            <= float(area["radius_km"]) + 1e-9
        )
    geometry = area["geometry"]
    if geometry["type"] == "Polygon":
        return point_in_polygon(lon, lat, geometry["coordinates"])
    return any(
        point_in_polygon(lon, lat, polygon) for polygon in geometry["coordinates"]
    )


def area_summary(area: dict) -> dict:
    if area["type"] == "radius":
        radius = float(area["radius_km"])
        return {
            "type": "radius",
            "label": f"circle radius {radius:g} km",
            "centerLat": float(area["center_lat"]),
            "centerLon": float(area["center_lon"]),
            "radiusKm": radius,
        }
    geometry = area["geometry"]
    polygons = (
        [geometry["coordinates"]]
        if geometry["type"] == "Polygon"
        else geometry["coordinates"]
    )
    vertices = sum(len(ring) for polygon in polygons for ring in polygon)
    label = (
        f"{geometry['type']} ({len(polygons)} polygon"
        f"{'s' if len(polygons) != 1 else ''}, {vertices} vertices)"
    )
    return {
        "type": geometry["type"].lower(),
        "label": label,
        "polygonCount": len(polygons),
        "vertexCount": vertices,
    }
