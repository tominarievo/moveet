"""Area weights for JGD2011 half meshes and polygon trade areas.

GeoJSON edges are straight in longitude/latitude. Areas use a spherical
surface integral, not square degrees. The common radius factor cancels.
"""

from __future__ import annotations

import math

from .geometry import area_contains

# Half of a 500m mesh's latitude/longitude angular extent (not a 500m square).
HALF_LAT = 1 / 480
HALF_LON = 1 / 320


def _ring_area(ring) -> float:
    """Integrate sin(latitude) d(longitude) along linear lon/lat edges."""
    points = list(ring.coords)
    reference = math.sin(math.radians(points[0][1]))
    terms = []
    for (x0, y0), (x1, y1) in zip(points, points[1:]):
        half_delta = math.radians(y1 - y0) / 2
        sinc = math.sin(half_delta) / half_delta if half_delta else 1.0
        mean_sin = math.sin(math.radians((y0 + y1) / 2)) * sinc
        terms.append(math.radians(x1 - x0) * (mean_sin - reference))
    return abs(math.fsum(terms))


def _surface_area(geometry) -> float:
    if geometry.is_empty:
        return 0.0
    if geometry.geom_type == "Polygon":
        return max(0.0, _ring_area(geometry.exterior) - math.fsum(
            _ring_area(ring) for ring in geometry.interiors
        ))
    if hasattr(geometry, "geoms"):
        return math.fsum(_surface_area(part) for part in geometry.geoms)
    # Boundary-only contact (points or lines) has no population weight.
    return 0.0


class MeshCoverage:
    """Build a polygon union once per table; keep legacy radius selection."""

    def __init__(self, area: dict):
        self.area = area
        self.polygon = None
        if area["type"] == "radius":
            return
        try:
            from shapely.geometry import Polygon, box
            from shapely.ops import unary_union
        except ImportError as error:
            raise SystemExit(
                "Polygon area weighting requires Shapely: "
                "python -m pip install -r json-edit/requirements.txt"
            ) from error
        geometry = area["geometry"]
        rings_list = (
            [geometry["coordinates"]] if geometry["type"] == "Polygon"
            else geometry["coordinates"]
        )
        polygons = []
        for rings in rings_list:
            xy = [[[float(p[0]), float(p[1])] for p in ring] for ring in rings]
            if any(not math.isfinite(x) or not math.isfinite(y)
                   or not -180 <= x <= 180 or not -90 <= y <= 90
                   for ring in xy for x, y in ring):
                raise ValueError("Polygon coordinates must be finite longitude/latitude")
            if any(abs(a[0] - b[0]) > 180
                   for ring in xy for a, b in zip(ring, ring[1:] + ring[:1])):
                raise ValueError("Polygons crossing the antimeridian are not supported")
            polygon = Polygon(xy[0], xy[1:])
            if not polygon.is_valid or polygon.is_empty or polygon.area <= 0:
                raise ValueError("Trade area polygon must be valid and have positive area")
            polygons.append(polygon)
        self.polygon = unary_union(polygons)
        self.bounds = self.polygon.bounds
        self.box = box

    def fraction(self, lat: float, lon: float) -> float:
        if self.polygon is None:
            return int(area_contains(self.area, lat, lon))
        west, south = lon - HALF_LON, lat - HALF_LAT
        east, north = lon + HALF_LON, lat + HALF_LAT
        minx, miny, maxx, maxy = self.bounds
        if east <= minx or west >= maxx or north <= miny or south >= maxy:
            return 0.0
        cell = self.box(west, south, east, north)
        if self.polygon.covers(cell):
            return 1.0
        fraction = _surface_area(self.polygon.intersection(cell)) / _surface_area(cell)
        if fraction < 1e-10:
            return 0.0
        if fraction > 1 - 1e-10:
            return 1.0
        return max(0.0, min(1.0, fraction))
