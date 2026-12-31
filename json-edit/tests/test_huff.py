import math
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
JSON_EDIT = ROOT / "json-edit"
if str(JSON_EDIT) not in sys.path:
    sys.path.insert(0, str(JSON_EDIT))

from mjedit import huff as gen  # noqa: E402
from mjedit.geometry import haversine_km  # noqa: E402


class HuffTests(unittest.TestCase):
    def test_no_competitors_means_full_share(self):
        target = {"lat": 36.68, "lon": 137.29, "attractiveness": 2.0}
        self.assertEqual(gen.huff_share(36.68, 137.29, target, [], 0.5), 1.0)

    def test_beta_zero_ignores_distance(self):
        target = {"lat": 36.68, "lon": 137.29, "attractiveness": 2.0}
        comps = [
            {"lat": 36.70, "lon": 137.31, "attractiveness": 1.0},
            {"lat": 36.60, "lon": 137.20, "attractiveness": 1.0},
        ]
        self.assertAlmostEqual(gen.huff_share(36.68, 137.29, target, comps, 0.0), 0.5)

    def test_known_formula(self):
        target = {"lat": 36.68, "lon": 137.29, "attractiveness": 1.5}
        comp = {"lat": 36.69, "lon": 137.30, "attractiveness": 1.0}
        lat, lon, beta = 36.677, 137.295, 0.5
        dt = haversine_km(lat, lon, target["lat"], target["lon"])
        dc = haversine_km(lat, lon, comp["lat"], comp["lon"])
        expected = (1.5 * math.exp(-beta * dt)) / (
            1.5 * math.exp(-beta * dt) + 1.0 * math.exp(-beta * dc)
        )
        self.assertAlmostEqual(gen.huff_share(lat, lon, target, [comp], beta), expected, places=12)

    def test_swap_target_and_single_competitor_sums_to_one(self):
        a = {"lat": 36.68, "lon": 137.29, "attractiveness": 1.3}
        b = {"lat": 36.69, "lon": 137.30, "attractiveness": 0.7}
        p = gen.huff_share(36.677, 137.295, a, [b], 0.5)
        q = gen.huff_share(36.677, 137.295, b, [a], 0.5)
        self.assertAlmostEqual(p + q, 1.0, places=12)

    def test_distance_and_attractiveness_move_share_in_expected_direction(self):
        target = {"lat": 36.68, "lon": 137.29, "attractiveness": 1.0}
        comp = {"lat": 36.70, "lon": 137.31, "attractiveness": 1.0}
        near = gen.huff_share(36.681, 137.291, target, [comp], 0.5)
        far = gen.huff_share(36.699, 137.309, target, [comp], 0.5)
        self.assertGreater(near, far)
        stronger = gen.huff_share(
            36.68, 137.29, {**target, "attractiveness": 3.0}, [comp], 0.5
        )
        self.assertGreater(stronger, gen.huff_share(36.68, 137.29, target, [comp], 0.5))


if __name__ == "__main__":
    unittest.main()
