import json
import random
import sys
import tempfile
import unittest
from collections import Counter
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[2]
JSON_EDIT = ROOT / "json-edit"
sys.path.insert(0, str(JSON_EDIT))

from mjedit.network import RoadNetwork, compute_worker_pair_shares  # noqa: E402
from mjedit.scenario import build_scenario, sample_by_item_share  # noqa: E402


def group_of(item):
    return item["group"]


def share_of(item):
    return item["share"]


class SampleByItemShareTests(unittest.TestCase):
    def setUp(self):
        # Every item has a share of its own, and group "a" has the highest ones.
        self.items = [
            {"id": f"{group}{i}", "group": group, "share": base + i * 0.001}
            for group, base in (("a", 0.30), ("b", 0.20), ("c", 0.10))
            for i in range(30)
        ]

    def sample(self, seed):
        return sample_by_item_share(
            self.items, group_of, share_of, random.Random(seed)
        )

    def test_counts_stay_within_one_of_the_expectation(self):
        expected = Counter()
        for item in self.items:
            expected[item["group"]] += item["share"]
        for seed in range(50):
            kept = self.sample(seed)
            self.assertEqual(len({item["id"] for item in kept}), len(kept))
            self.assertLess(abs(len(kept) - sum(expected.values())), 1)
            counts = Counter(item["group"] for item in kept)
            for group, value in expected.items():
                self.assertLess(abs(counts[group] - value), 1, (seed, group))

    def test_every_item_is_kept_as_often_as_its_share(self):
        runs = 4000
        hits = Counter()
        for seed in range(runs):
            hits.update(item["id"] for item in self.sample(seed))
        for item in self.items:
            self.assertAlmostEqual(
                hits[item["id"]] / runs, item["share"], delta=0.04, msg=item["id"]
            )

    def test_seed_decides_the_selection(self):
        ids = lambda seed: [item["id"] for item in self.sample(seed)]
        self.assertEqual(ids(1), ids(1))
        self.assertGreater(len({frozenset(ids(seed)) for seed in range(20)}), 15)

    def test_certain_and_impossible_items(self):
        items = [
            {"id": i, "group": "g", "share": float(i % 2)} for i in range(20)
        ]
        for seed in range(20):
            kept = sample_by_item_share(
                items, group_of, share_of, random.Random(seed)
            )
            self.assertEqual({item["id"] for item in kept}, set(range(1, 20, 2)))
        self.assertEqual(
            sample_by_item_share([], group_of, share_of, random.Random(1)), []
        )


class DetourScenarioTests(unittest.TestCase):
    """OD worker pairs with a road-network detour, through build_scenario."""

    BETA = 0.3
    GAMMA = 0.05

    def setUp(self):
        # One straight two-way road; homes in the west, workplaces in the east.
        lons = [round(137.0 + i * 0.002, 6) for i in range(41)]
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "network.geojson"
            path.write_text(
                json.dumps({
                    "type": "FeatureCollection",
                    "features": [{
                        "type": "Feature",
                        "properties": {"highway": "primary", "maxspeed": "50"},
                        "geometry": {
                            "type": "LineString",
                            "coordinates": [[lon, 36.7] for lon in lons],
                        },
                    }],
                }),
                encoding="utf-8",
            )
            self.network = RoadNetwork(path)

        def mesh(code, lon):
            return {"mesh_code": code, "lat": 36.7, "lon": lon, "weight": 1.0}

        self.homes = [mesh(f"h{i}", lons[i * 4]) for i in range(5)]
        works = [mesh(f"w{i:02}", lons[20 + i]) for i in range(20)]
        # 100 pairs, all different.
        self.pairs = [{"home": h, "work": w} for h in self.homes for w in works]
        self.target = {"lat": 36.7, "lon": lons[14], "attractiveness": 1.0}
        self.competitors = [{"lat": 36.7, "lon": lons[30], "attractiveness": 1.0}]

    def build(self, seed, gamma=GAMMA):
        args = SimpleNamespace(
            seed=seed,
            scenario_start_hour=7.0,
            duration_hours=18.0,
            worker_start_hour=16.0,
            worker_end_hour=20.0,
            home_start_hour=9.0,
            home_end_hour=20.0,
            store_dwell_seconds=60,
        )
        return build_scenario(
            pop_rows=self.homes,
            emp_rows=[],
            target=self.target,
            competitors=self.competitors,
            mode={"car_share": 1.0},
            beta=self.BETA,
            scale=1,
            excluded_origins=set(),
            args=args,
            demand={"worker_potential": len(self.pairs), "home_potential": 0},
            worker_pairs=self.pairs,
            network=self.network,
            detour_gamma=gamma,
        )

    @staticmethod
    def trips(build):
        return frozenset(
            (record["home_mesh"], record["origin_mesh"]) for record in build["records"]
        )

    def test_kept_pairs_follow_the_shares_of_every_home(self):
        shares, _ = compute_worker_pair_shares(
            self.network, self.pairs, self.target, self.competitors,
            self.BETA, self.GAMMA,
        )
        expected = Counter()
        for (home, _work), share in shares.items():
            expected[home] += share
        for seed in range(10):
            build = self.build(seed)
            self.assertIsNotNone(build["detour"])
            self.assertLess(abs(build["kept_workers"] - sum(expected.values())), 1)
            for home, value in expected.items():
                self.assertLess(
                    abs(build["kept_worker_by_home"][home] - value), 1, (seed, home)
                )

    def test_seed_changes_the_kept_pairs(self):
        self.assertEqual(self.trips(self.build(1)), self.trips(self.build(1)))
        self.assertGreater(len({self.trips(self.build(s)) for s in range(10)}), 5)

    def test_detour_changes_the_target_share(self):
        with_detour = self.build(1, gamma=0.5)
        without = self.build(1, gamma=0.0)
        self.assertIsNone(without["detour"])
        # The target lies between most homes and all workplaces, so a stronger
        # detour penalty is in its favour.
        self.assertGreater(
            with_detour["worker_share_avg"], without["worker_share_avg"]
        )
        self.assertGreater(with_detour["kept_workers"], without["kept_workers"])


if __name__ == "__main__":
    unittest.main()
