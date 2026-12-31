import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
JSON_EDIT = ROOT / "json-edit"
if str(JSON_EDIT) not in sys.path:
    sys.path.insert(0, str(JSON_EDIT))

from mjedit import geometry as gen  # noqa: E402


SQUARE = [[0.0, 0.0], [10.0, 0.0], [10.0, 10.0], [0.0, 10.0], [0.0, 0.0]]
HOLE = [[4.0, 4.0], [6.0, 4.0], [6.0, 6.0], [4.0, 6.0], [4.0, 4.0]]


class GeometryTests(unittest.TestCase):
    def test_point_in_ring(self):
        self.assertTrue(gen.point_in_ring(2, 2, SQUARE))
        self.assertFalse(gen.point_in_ring(-1, 2, SQUARE))
        self.assertFalse(gen.point_in_ring(2, 2, SQUARE[:2]))

    def test_point_in_polygon_respects_holes(self):
        self.assertTrue(gen.point_in_polygon(2, 2, [SQUARE]))
        self.assertFalse(gen.point_in_polygon(5, 5, [SQUARE, HOLE]))
        self.assertTrue(gen.point_in_polygon(5, 5, [SQUARE]))

    def test_area_contains_radius_and_polygon(self):
        radius = {
            "type": "radius",
            "center_lat": 36.68,
            "center_lon": 137.29,
            "radius_km": 1.0,
        }
        self.assertTrue(gen.area_contains(radius, 36.68, 137.29))
        self.assertFalse(gen.area_contains(radius, 36.75, 137.29))
        polygon = {"type": "polygon", "geometry": {"type": "Polygon", "coordinates": [SQUARE]}}
        self.assertTrue(gen.area_contains(polygon, 5, 5))
        self.assertFalse(gen.area_contains(polygon, 11, 5))
        multi = {
            "type": "multipolygon",
            "geometry": {"type": "MultiPolygon", "coordinates": [[SQUARE], [[[20, 20], [22, 20], [22, 22], [20, 22], [20, 20]]]]},
        }
        self.assertTrue(gen.area_contains(multi, 5, 5))
        self.assertTrue(gen.area_contains(multi, 21, 21))
        self.assertFalse(gen.area_contains(multi, 15, 5))

    def test_area_summary_labels(self):
        radius = {
            "type": "radius",
            "center_lat": 36.68,
            "center_lon": 137.29,
            "radius_km": 5,
        }
        self.assertEqual(gen.area_summary(radius)["label"], "circle radius 5 km")
        polygon = {
            "type": "polygon",
            "geometry": {"type": "Polygon", "coordinates": [[[0, 0], [1, 0], [1, 1], [0, 0]]]},
        }
        summary = gen.area_summary(polygon)
        self.assertEqual(summary["type"], "polygon")
        self.assertEqual(summary["polygonCount"], 1)
        self.assertEqual(summary["vertexCount"], 4)

    def test_normalize_geometry_rejects_invalid(self):
        with self.assertRaises(SystemExit):
            gen.normalize_geometry({"type": "Point", "coordinates": [0, 0]}, "test")
        with self.assertRaises(SystemExit):
            gen.normalize_geometry(
                {"type": "Polygon", "coordinates": [[[0, 0], [1, 0]]]}, "test"
            )


if __name__ == "__main__":
    unittest.main()
