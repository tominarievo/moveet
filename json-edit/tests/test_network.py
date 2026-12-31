import json
import math
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
JSON_EDIT = ROOT / "json-edit"
if str(JSON_EDIT) not in sys.path:
    sys.path.insert(0, str(JSON_EDIT))

from mjedit import network as gen  # noqa: E402
from mjedit.geometry import haversine_km  # noqa: E402


def line(props, *points):
    return {
        "type": "Feature",
        "properties": props,
        "geometry": {
            "type": "LineString",
            "coordinates": [[lon, lat] for lat, lon in points],
        },
    }


class RoadNetworkTests(unittest.TestCase):
    def write_network(self, tmp: Path, features: list[dict]) -> Path:
        path = tmp / "network.geojson"
        path.write_text(
            json.dumps({"type": "FeatureCollection", "features": features}),
            encoding="utf-8",
        )
        return path

    def test_parse_speed(self):
        self.assertEqual(gen.parse_speed_kph("50"), 50.0)
        self.assertEqual(gen.parse_speed_kph("60 km/h"), 60.0)
        self.assertAlmostEqual(gen.parse_speed_kph("30 mph"), 48.28032)
        self.assertIsNone(gen.parse_speed_kph(None))
        self.assertIsNone(gen.parse_speed_kph("signals"))

    def test_oneway_is_respected(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = self.write_network(
                Path(tmp),
                [
                    line(
                        {"highway": "primary", "oneway": "yes", "maxspeed": "40"},
                        (36.0, 137.0),
                        (36.0, 137.01),
                    )
                ],
            )
            net = gen.RoadNetwork(path)
            a = net.snap(36.0, 137.0)
            b = net.snap(36.0, 137.01)
            self.assertIn(b, net.shortest_from(a, {b}))
            self.assertNotIn(a, net.shortest_from(b, {a}))

    def test_detour_prefers_store_on_the_route(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = self.write_network(
                Path(tmp),
                [
                    line(
                        {"highway": "trunk", "maxspeed": "60"},
                        (36.0, 137.0),
                        (36.0, 137.01),
                    ),
                    line(
                        {"highway": "trunk", "maxspeed": "60"},
                        (36.0, 137.01),
                        (36.0, 137.02),
                    ),
                    line(
                        {"highway": "residential", "maxspeed": "30"},
                        (36.0, 137.01),
                        (36.01, 137.01),
                    ),
                ],
            )
            net = gen.RoadNetwork(path)
            home = {"mesh_code": "h", "lat": 36.0, "lon": 137.0}
            work = {"mesh_code": "w", "lat": 36.0, "lon": 137.02}
            target = {"id": "t", "lat": 36.0, "lon": 137.01, "attractiveness": 1.0}
            competitor = {
                "id": "c",
                "lat": 36.01,
                "lon": 137.01,
                "attractiveness": 1.0,
            }
            pair = [{"home": home, "work": work}]

            shares_no_detour, stats0 = gen.compute_worker_pair_shares(
                net, pair, target, [competitor], beta=0.0, detour_gamma=0.0
            )
            self.assertAlmostEqual(shares_no_detour[("h", "w")], 0.5, places=12)
            self.assertEqual(stats0["averageTargetDetourMinutes"], 0.0)

            shares, stats = gen.compute_worker_pair_shares(
                net, pair, target, [competitor], beta=0.0, detour_gamma=0.05
            )
            # Target lies on home->work, so its detour is zero; the competitor
            # requires a return trip along its access road.
            side_km = haversine_km(36.0, 137.01, 36.01, 137.01)
            side_min = side_km / 30.0 * 60.0
            expected = 1.0 / (1.0 + math.exp(-0.05 * 2 * side_min))
            self.assertAlmostEqual(shares[("h", "w")], expected, places=9)
            self.assertGreater(shares[("h", "w")], 0.5)
            self.assertEqual(stats["averageTargetDetourMinutes"], 0.0)
            self.assertGreater(stats["averageAllStoreDetourMinutes"], 0.0)
            self.assertEqual(stats["fallbackStraightLineDetours"], 0)

    def test_unroutable_pair_falls_back_to_straight_line(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = self.write_network(
                Path(tmp),
                [
                    line({"highway": "residential"}, (36.0, 137.0), (36.0, 137.01)),
                    line({"highway": "residential"}, (36.2, 137.2), (36.2, 137.21)),
                ],
            )
            net = gen.RoadNetwork(path)
            home = {"mesh_code": "h", "lat": 36.0, "lon": 137.0}
            work = {"mesh_code": "w", "lat": 36.2, "lon": 137.2}
            target = {"id": "t", "lat": 36.0, "lon": 137.01, "attractiveness": 1.0}
            competitor = {"id": "c", "lat": 36.2, "lon": 137.21, "attractiveness": 1.0}
            shares, stats = gen.compute_worker_pair_shares(
                net,
                [{"home": home, "work": work}],
                target,
                [competitor],
                beta=0.0,
                detour_gamma=0.05,
            )
            self.assertEqual(stats["fallbackStraightLineDetours"], 2)
            self.assertTrue(0.0 <= shares[("h", "w")] <= 1.0)


if __name__ == "__main__":
    unittest.main()
