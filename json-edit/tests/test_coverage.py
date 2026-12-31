import json
import math
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

JSON_EDIT = Path(__file__).resolve().parents[1]
FIXTURES = JSON_EDIT / "tests" / "fixtures"
sys.path.insert(0, str(JSON_EDIT))

from mjedit.coverage import HALF_LAT, HALF_LON, MeshCoverage
from mjedit.estat import decode_mesh_center, read_age_sex_rows, read_mesh_rows
from mjedit.paths import SOURCES

CODE = "553702131"
LAT, LON = decode_mesh_center(CODE)
WEST, EAST = LON - HALF_LON, LON + HALF_LON
SOUTH, NORTH = LAT - HALF_LAT, LAT + HALF_LAT


def rectangle(west, south, east, north):
    return [[west, south], [east, south], [east, north], [west, north], [west, south]]


def area(*polygons):
    return {"type": "multipolygon", "geometry": {
        "type": "MultiPolygon", "coordinates": list(polygons),
    }}


FULL = rectangle(WEST, SOUTH, EAST, NORTH)
PART = rectangle(WEST, SOUTH, WEST + (EAST - WEST) * 0.3, NORTH)


class MeshCoverageTests(unittest.TestCase):
    def fraction(self, *polygons):
        return MeshCoverage(area(*polygons)).fraction(LAT, LON)

    def test_full_outside_and_boundary_only(self):
        self.assertEqual(self.fraction([FULL]), 1)
        self.assertEqual(self.fraction([rectangle(EAST, SOUTH, EAST + 0.01, NORTH)]), 0)
        self.assertEqual(self.fraction([rectangle(140, 40, 141, 41)]), 0)

    def test_thirty_percent_even_when_center_is_outside(self):
        self.assertAlmostEqual(self.fraction([PART]), 0.3, places=9)

    def test_hole_and_ring_orientation(self):
        hole = rectangle(LON - HALF_LON / 2, LAT - HALF_LAT / 2,
                         LON + HALF_LON / 2, LAT + HALF_LAT / 2)
        expected = 1 - 0.5 * (
            math.sin(math.radians(LAT + HALF_LAT / 2))
            - math.sin(math.radians(LAT - HALF_LAT / 2))
        ) / (math.sin(math.radians(NORTH)) - math.sin(math.radians(SOUTH)))
        self.assertAlmostEqual(self.fraction([FULL, hole]), expected, places=9)
        self.assertAlmostEqual(self.fraction([FULL[::-1], hole[::-1]]), expected, places=9)

    def test_overlap_is_counted_once_and_disjoint_parts_add(self):
        left = rectangle(WEST, SOUTH, WEST + (EAST - WEST) * 0.6, NORTH)
        middle = rectangle(WEST + (EAST - WEST) * 0.3, SOUTH,
                           WEST + (EAST - WEST) * 0.8, NORTH)
        self.assertAlmostEqual(self.fraction([left], [middle]), 0.8, places=9)
        self.assertAlmostEqual(self.fraction([PART], [PART]), 0.3, places=9)
        right = rectangle(EAST - (EAST - WEST) * 0.2, SOUTH, EAST, NORTH)
        self.assertAlmostEqual(self.fraction([PART], [right]), 0.5, places=9)

    def test_latitude_area_and_concave_polygon(self):
        lower = rectangle(WEST, SOUTH, EAST, LAT)
        expected = ((math.sin(math.radians(LAT)) - math.sin(math.radians(SOUTH)))
                    / (math.sin(math.radians(NORTH)) - math.sin(math.radians(SOUTH))))
        self.assertAlmostEqual(self.fraction([lower]), expected, places=9)
        concave = [[WEST, SOUTH], [EAST, SOUTH], [EAST, LAT],
                   [LON, LAT], [LON, NORTH], [WEST, NORTH], [WEST, SOUTH]]
        self.assertAlmostEqual(self.fraction([concave]), expected + (1 - expected) / 2,
                               places=9)

    def test_invalid_polygon_fails_explicitly(self):
        bowtie = [[WEST, SOUTH], [EAST, NORTH], [EAST, SOUTH], [WEST, NORTH]]
        with self.assertRaisesRegex(ValueError, "valid"):
            self.fraction([bowtie])

    def test_mesh_quadrants_have_consistent_bounds(self):
        for quadrant in "1234":
            lat, lon = decode_mesh_center(CODE[:-1] + quadrant)
            cell = rectangle(lon - HALF_LON, lat - HALF_LAT,
                             lon + HALF_LON, lat + HALF_LAT)
            self.assertEqual(MeshCoverage(area([cell])).fraction(lat, lon), 1)

    def test_population_employees_and_age_counts_use_same_weight(self):
        for kind in ("population", "employees"):
            path = FIXTURES / "estat" / SOURCES[kind]["csv_name"]
            full = read_mesh_rows(path, SOURCES[kind]["field"], area([FULL]))
            part = read_mesh_rows(path, SOURCES[kind]["field"], area([PART]))
            self.assertEqual([row["mesh_code"] for row in full], [CODE])
            self.assertEqual([row["mesh_code"] for row in part], [CODE])
            self.assertAlmostEqual(part[0]["raw"], full[0]["raw"] * 0.3, places=7)
        path = FIXTURES / "estat" / SOURCES["age_sex"]["csv_name"]
        full = read_age_sex_rows(path, area([FULL]))[CODE]
        part = read_age_sex_rows(path, area([PART]))[CODE]
        for sex in ("total", "male", "female"):
            for actual, whole in zip(part[sex], full[sex]):
                self.assertAlmostEqual(actual, whole * 0.3, places=7)


class CoverageCliTests(unittest.TestCase):
    def config(self, ring):
        config = json.loads((FIXTURES / "stores.fixture.json").read_text(encoding="utf-8"))
        config.update(trade_area={"type": "Polygon", "coordinates": [ring]},
                      scale=0.1, competitors=[], mode={"car_share": 1})
        return config

    def preview(self, config):
        result = subprocess.run(
            [sys.executable, str(JSON_EDIT / "mesh_population.py")],
            input=json.dumps(config), capture_output=True, text=True, encoding="utf-8",
            env={**os.environ, "JSON_EDIT_DATA_DIR": str(FIXTURES / "estat"),
                 "PYTHONUTF8": "1"}, timeout=30,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        return json.loads(result.stdout)

    def test_preview_scales_full_and_filtered_audiences_once(self):
        for filtered in (False, True):
            with self.subTest(filtered=filtered):
                full, part = self.config(FULL), self.config(PART)
                if not filtered:
                    full["audience"] = part["audience"] = {"daily_visit_rate": 0.2}
                whole, weighted = self.preview(full), self.preview(part)
                for key in ("population", "eligiblePopulation", "estimatedDailyVisitors"):
                    self.assertAlmostEqual(weighted[key], whole[key] * 0.3, places=7)
                self.assertEqual(weighted["populationMeshes"], 1)
                self.assertEqual(weighted["targetShare"], 1)
                self.assertEqual(weighted["estimatedTargetDailyVisitors"],
                                 round(weighted["estimatedDailyVisitors"], 1))

    def test_generator_consumes_weighted_population_and_employees(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            summaries = []
            for index, ring in enumerate((FULL, PART)):
                config = self.config(ring)
                config["audience"] = {"daily_visit_rate": 0.2}
                stores = root / f"stores-{index}.json"
                stores.write_text(json.dumps(config), encoding="utf-8")
                out = root / f"out-{index}"
                result = subprocess.run([
                    sys.executable, str(JSON_EDIT / "generate.py"),
                    "--stores", str(stores), "--data-dir", str(FIXTURES / "estat"),
                    "--out-dir", str(out), "--no-publish", "--name", "weighted",
                ], capture_output=True, text=True, encoding="utf-8",
                    env={**os.environ, "PYTHONUTF8": "1"}, timeout=30)
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                summary = json.loads((out / "weighted-summary.json").read_text(encoding="utf-8"))
                self.assertAlmostEqual(summary["populationInArea"],
                                       self.preview(config)["population"], places=7)
                summaries.append(summary)
            self.assertAlmostEqual(summaries[1]["populationInArea"],
                                   summaries[0]["populationInArea"] * 0.3, places=7)
            self.assertAlmostEqual(summaries[1]["counts"]["employeeTotal"],
                                   summaries[0]["counts"]["employeeTotal"] * 0.3, places=7)


if __name__ == "__main__":
    unittest.main()
