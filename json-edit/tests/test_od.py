import csv
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
JSON_EDIT = ROOT / "json-edit"
FIXTURES = JSON_EDIT / "tests" / "fixtures"
if str(JSON_EDIT) not in sys.path:
    sys.path.insert(0, str(JSON_EDIT))

from mjedit import od as odmod  # noqa: E402
from mjedit.paths import (  # noqa: E402
    DEFAULT_MESH_MUNICIPALITY_PATH,
    DEFAULT_OD_PATH,
)


class OdPlanTests(unittest.TestCase):
    def test_proportional_mesh_allocation_and_outside_counts(self):
        mesh_muni = {
            "h1": "A",
            "h2": "A",
            "hx": "A",
            "e1": "A",
            "e2": "A",
            "b1": "B",
        }
        names = {"A": "Muni A", "B": "Muni B"}
        bbox = (137.25, 36.65, 137.35, 36.72)
        home_rows = [
            {"mesh_code": "h1", "lat": 36.68, "lon": 137.29, "population_total": 50},
            {
                "mesh_code": "h2",
                "lat": 36.681,
                "lon": 137.291,
                "population_total": 150,
            },
        ]
        all_pop_rows = [
            {"mesh_code": "h1", "lat": 36.68, "lon": 137.29, "raw": 50},
            {"mesh_code": "h2", "lat": 36.681, "lon": 137.291, "raw": 150},
            {"mesh_code": "hx", "lat": 36.682, "lon": 137.292, "raw": 200},
        ]
        all_emp_rows = [
            {"mesh_code": "e1", "lat": 36.69, "lon": 137.30, "raw": 30},
            {"mesh_code": "e2", "lat": 36.691, "lon": 137.301, "raw": 70},
            {"mesh_code": "b1", "lat": 36.70, "lon": 137.31, "raw": 100},
        ]
        flows = {
            "A": {
                "A": 80,
                "B": 20,
                odmod.OUTSIDE_TOYAMA_CODE: 100,
            }
        }
        plan = odmod.estimate_worker_od_plan(
            home_rows=home_rows,
            all_pop_rows=all_pop_rows,
            all_emp_rows=all_emp_rows,
            mesh_municipality=mesh_muni,
            municipality_names=names,
            od_flows=flows,
            map_bbox=bbox,
            audience_ratio=0.5,
            avg_visit_rate=0.2,
            scale=1.0,
        )
        self.assertAlmostEqual(plan["workers_home"], 100.0)
        self.assertAlmostEqual(plan["workers_in_map"], 50.0)
        self.assertAlmostEqual(plan["workers_outside_toyama"], 50.0)
        self.assertEqual(plan["worker_potential"], 5)
        self.assertEqual(len(plan["worker_pairs"]), 5)
        self.assertEqual(sum(plan["worker_home_alloc"].values()), 5)
        self.assertEqual(sum(plan["work_alloc"].values()), 5)
        self.assertEqual(set(plan["work_alloc"]), {"e1", "e2", "b1"})
        self.assertEqual(set(plan["worker_home_alloc"]), {"h1", "h2"})
        plan2 = odmod.estimate_worker_od_plan(
            home_rows=home_rows,
            all_pop_rows=all_pop_rows,
            all_emp_rows=all_emp_rows,
            mesh_municipality=mesh_muni,
            municipality_names=names,
            od_flows=flows,
            map_bbox=bbox,
            audience_ratio=0.5,
            avg_visit_rate=0.2,
            scale=1.0,
        )
        self.assertEqual(plan["work_alloc"], plan2["work_alloc"])
        self.assertEqual(plan["worker_home_alloc"], plan2["worker_home_alloc"])

    def test_map_bbox_excludes_workplaces_outside_map(self):
        mesh_muni = {"h1": "A", "e1": "A", "e2": "A"}
        home_rows = [
            {"mesh_code": "h1", "lat": 36.68, "lon": 137.29, "population_total": 100}
        ]
        plan = odmod.estimate_worker_od_plan(
            home_rows=home_rows,
            all_pop_rows=[
                {"mesh_code": "h1", "lat": 36.68, "lon": 137.29, "raw": 100}
            ],
            all_emp_rows=[
                {"mesh_code": "e1", "lat": 36.68, "lon": 137.29, "raw": 50},
                {"mesh_code": "e2", "lat": 37.00, "lon": 138.00, "raw": 50},
            ],
            mesh_municipality=mesh_muni,
            municipality_names={"A": "Muni A"},
            od_flows={"A": {"A": 100}},
            map_bbox=(137.25, 36.65, 137.35, 36.72),
            audience_ratio=0.5,
            avg_visit_rate=0.2,
            scale=1.0,
        )
        self.assertAlmostEqual(plan["workers_in_map"], 50.0)
        self.assertAlmostEqual(plan["workers_outside_map"], 50.0)
        self.assertIn("e1", plan["work_alloc"])
        self.assertNotIn("e2", plan["work_alloc"])


class OdDataTests(unittest.TestCase):
    def test_compact_od_and_mesh_municipality_files(self):
        flows = odmod.load_od_csv(DEFAULT_OD_PATH)
        self.assertEqual(flows["16201"]["16202"], 3415)
        self.assertEqual(flows["16323"]["16201"], 5817)
        mesh_muni, names = odmod.load_mesh_municipality(
            DEFAULT_MESH_MUNICIPALITY_PATH
        )
        self.assertGreater(len(mesh_muni), 5000)
        self.assertEqual(mesh_muni["553702131"], "16323")
        self.assertEqual(names["16323"], "立山町")

    def test_map_bbox_comes_from_the_map_metadata(self):
        # The maps themselves are not in the repo.
        with tempfile.TemporaryDirectory() as tmp:
            meta = Path(tmp) / "meta.json"
            self.assertIsNone(odmod.load_map_bbox(meta))
            meta.write_text(json.dumps({"bbox": [137.2, 36.6, 137.3, 36.7]}), encoding="utf-8")
            self.assertEqual(odmod.load_map_bbox(meta), (137.2, 36.6, 137.3, 36.7))
            meta.write_text(json.dumps({"id": "no-bbox"}), encoding="utf-8")
            self.assertIsNone(odmod.load_map_bbox(meta))

    def test_generate_uses_synthetic_od_and_reports_commute_od(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            mesh_codes = set()
            for name in ("tblT001141H16.txt", "tblT001163H16.txt"):
                lines = (FIXTURES / "estat" / name).read_text(
                    encoding="cp932"
                ).splitlines()
                for line in lines[2:]:
                    if line.strip():
                        mesh_codes.add(line.split(",")[0].strip())
            with open(tmp_path / "mesh.csv", "w", newline="", encoding="utf-8") as f:
                w = csv.writer(f)
                w.writerow(["mesh_code", "municipality_code", "municipality_name"])
                for code in sorted(mesh_codes):
                    w.writerow([code, "16323", "立山町"])
            with open(tmp_path / "od.csv", "w", newline="", encoding="utf-8") as f:
                w = csv.writer(f)
                w.writerow(
                    ["residence_code", "residence_name", "workplace_code", "workplace_name", "workers"]
                )
                w.writerow(["16323", "立山町", "16323", "立山町", "1000"])
            out_dir = tmp_path / "out"
            result = subprocess.run(
                [
                    sys.executable,
                    str(JSON_EDIT / "generate.py"),
                    "--stores",
                    str(FIXTURES / "stores.fixture.json"),
                    "--data-dir",
                    str(FIXTURES / "estat"),
                    "--out-dir",
                    str(out_dir),
                    "--commute-od",
                    str(tmp_path / "od.csv"),
                    "--mesh-municipality",
                    str(tmp_path / "mesh.csv"),
                    "--no-publish",
                    "--name",
                    "od-fixture",
                ],
                cwd=ROOT,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
            )
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            summary = json.loads(
                (out_dir / "od-fixture-summary.json").read_text(encoding="utf-8")
            )
            self.assertIn("commuteOd", summary)
            self.assertAlmostEqual(
                summary["commuteOd"]["workersLivingInTradeArea"], 1000.0
            )
            self.assertGreater(summary["counts"]["workerPotential"], 0)


if __name__ == "__main__":
    unittest.main()
