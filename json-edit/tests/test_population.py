import random
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
JSON_EDIT = ROOT / "json-edit"
if str(JSON_EDIT) not in sys.path:
    sys.path.insert(0, str(JSON_EDIT))

from mjedit import population as gen  # noqa: E402
from mjedit.scenario import select_by_share  # noqa: E402


def counts(male, female):
    return {"total": [m + f for m, f in zip(male, female)], "male": list(male), "female": list(female)}


class EligiblePopulationTests(unittest.TestCase):
    def test_missing_counts(self):
        self.assertEqual(gen.eligible_population(None, []), (0.0, 0.0))

    def test_or_union_uses_max_rate_for_overlap(self):
        male = [0] * 20
        female = [0] * 20
        # band index 4 = 20-24, 5 = 25-29, 6 = 30-34
        male[4] = 10
        female[4] = 10
        female[5] = 100
        male[5] = 100
        # condition A: 20-34 female 0.2, condition B: 25-29 all 0.5
        conditions = [
            {"age_min": 20, "age_max": 34, "sex": "female", "daily_visit_rate": 0.2},
            {"age_min": 25, "age_max": 29, "sex": "all", "daily_visit_rate": 0.5},
        ]
        eligible, weighted = gen.eligible_population(counts(male, female), conditions)
        # condition A matches female 20-34; condition B matches all sexes 25-29.
        # male 20-24 is not eligible.
        self.assertEqual(eligible, 210.0)
        # male 25-29 = 100 @0.5; female 25-29 = 100 @max(0.2,0.5)=0.5; female 20-24 = 10 @0.2
        self.assertAlmostEqual(weighted, 50.0 + 50.0 + 2.0)

    def test_partial_age_band_uses_age_coverage_fraction(self):
        male = [0] * 20
        female = [0] * 20
        male[0] = 50  # 0-4
        female[0] = 50
        conditions = [{"age_min": 0, "age_max": 2, "sex": "all", "daily_visit_rate": 0.3}]
        eligible, weighted = gen.eligible_population(counts(male, female), conditions)
        mass = 3 / 5
        self.assertAlmostEqual(eligible, 100 * mass)
        self.assertAlmostEqual(weighted, 100 * mass * 0.3)

    def test_open_ended_95_plus_matches_age_95_condition(self):
        male = [0] * 20
        female = [0] * 20
        male[19] = 20  # 95+
        female[19] = 30
        conditions = [{"age_min": 95, "age_max": 95, "sex": "male", "daily_visit_rate": 0.4}]
        eligible, weighted = gen.eligible_population(counts(male, female), conditions)
        self.assertEqual(eligible, 20.0)
        self.assertAlmostEqual(weighted, 8.0)
        # Existing behavior: open-ended band is keyed to its low age (95).
        eligible2, _ = gen.eligible_population(
            counts(male, female),
            [{"age_min": 96, "age_max": 120, "sex": "male", "daily_visit_rate": 0.4}],
        )
        self.assertEqual(eligible2, 0.0)

    def test_all_sexes_and_sex_specific(self):
        male = [10] * 20
        female = [20] * 20
        conditions = [{"age_min": 0, "age_max": 120, "sex": "all", "daily_visit_rate": 0.1}]
        eligible, weighted = gen.eligible_population(counts(male, female), conditions)
        self.assertEqual(eligible, 600.0)
        self.assertAlmostEqual(weighted, 60.0)


class AllocationTests(unittest.TestCase):
    def test_hamilton_allocate_deterministic(self):
        rows = [
            {"mesh_code": "a", "raw": 1},
            {"mesh_code": "b", "raw": 2},
            {"mesh_code": "c", "raw": 3},
        ]
        alloc = gen.hamilton_allocate(10, rows)
        self.assertEqual(sum(alloc.values()), 10)
        self.assertEqual(alloc, gen.hamilton_allocate(10, rows))
        self.assertEqual(alloc, {"a": 2, "b": 3, "c": 5})

    def test_hamilton_allocate_zero_cases(self):
        rows = [{"mesh_code": "a", "raw": 0}]
        self.assertEqual(gen.hamilton_allocate(5, rows), {"a": 0})
        self.assertEqual(gen.hamilton_allocate(0, rows), {"a": 0})

    def test_expand_slots_follows_sorted_mesh_order(self):
        rows = [
            {"mesh_code": "b", "raw": 1},
            {"mesh_code": "a", "raw": 1},
        ]
        slots = gen.expand_slots(rows, {"b": 2, "a": 1})
        self.assertEqual([r["mesh_code"] for r in slots], ["a", "b", "b"])

    def test_select_by_share_deterministic_and_respects_share(self):
        items = [{"id": i, "code": "a" if i < 5 else "b"} for i in range(10)]
        shares = {"a": 0.5, "b": 1.0}
        rng = random.Random(7)
        kept, counts_map, total = select_by_share(items, lambda x: x["code"], shares, rng)
        self.assertEqual(total, 8)
        self.assertEqual(counts_map, {"a": 3, "b": 5})
        rng2 = random.Random(7)
        kept2, _, _ = select_by_share(items, lambda x: x["code"], shares, rng2)
        self.assertEqual([x["id"] for x in kept], [x["id"] for x in kept2])
        self.assertEqual(select_by_share([], lambda x: "", {}, random.Random(1)), ([], {}, 0))


if __name__ == "__main__":
    unittest.main()
