import json
import os
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
JSON_EDIT = ROOT / "json-edit"
FIXTURES = JSON_EDIT / "tests" / "fixtures"


def run_helper(payload, data_dir=None):
    env = dict(os.environ)
    env["PYTHONUTF8"] = "1"
    if data_dir is not None:
        env["JSON_EDIT_DATA_DIR"] = str(data_dir)
    result = subprocess.run(
        [sys.executable, str(JSON_EDIT / "mesh_population.py")],
        input=json.dumps(payload).encode("utf-8"),
        capture_output=True,
        cwd=ROOT,
        env=env,
    )
    stdout = result.stdout.decode("utf-8").strip()
    return result.returncode, stdout, result.stderr.decode("utf-8", "replace")


class MeshPopulationTests(unittest.TestCase):
    def setUp(self):
        cfg = json.loads(
            (FIXTURES / "stores.fixture.json").read_text(encoding="utf-8")
        )
        self.payload = {
            "trade_area": cfg["trade_area"],
            "audience": cfg["audience"],
            "target_store": cfg["target_store"],
            "competitors": cfg["competitors"],
            "huff": cfg["huff"],
        }
        self.data_dir = FIXTURES / "estat"

    def test_fixture_success(self):
        code, stdout, stderr = run_helper(self.payload, self.data_dir)
        self.assertEqual(code, 0, stderr)
        data = json.loads(stdout)
        self.assertTrue(data["ok"])
        self.assertEqual(data["population"], 12323)
        self.assertEqual(data["eligiblePopulation"], 2549.0)
        self.assertAlmostEqual(data["estimatedDailyVisitors"], 387.2)
        self.assertAlmostEqual(data["estimatedTargetDailyVisitors"], 164.5)
        self.assertAlmostEqual(data["targetShare"], 0.4249079635753594)
        self.assertEqual(data["populationMeshes"], 28)
        self.assertEqual(data["huff"]["competitorCount"], 2)
        self.assertEqual(data["huff"]["decay_beta_per_km"], 0.5)
        breakdown = data["conditionBreakdown"]
        self.assertEqual(len(breakdown), 2)
        self.assertEqual(breakdown[0]["eligiblePopulation"], 1323.0)
        self.assertAlmostEqual(breakdown[0]["estimatedDailyVisitors"], 264.6)
        self.assertAlmostEqual(breakdown[0]["estimatedTargetDailyVisitors"], 112.7)
        self.assertEqual(breakdown[1]["eligiblePopulation"], 1226.0)
        self.assertAlmostEqual(breakdown[1]["estimatedDailyVisitors"], 122.6)
        self.assertAlmostEqual(breakdown[1]["estimatedTargetDailyVisitors"], 51.9)

    def test_no_competitors_share_is_one(self):
        payload = {**self.payload, "competitors": []}
        code, stdout, _ = run_helper(payload, self.data_dir)
        self.assertEqual(code, 0)
        data = json.loads(stdout)
        self.assertEqual(data["targetShare"], 1.0)
        self.assertAlmostEqual(
            data["estimatedTargetDailyVisitors"], data["estimatedDailyVisitors"]
        )

    def test_missing_trade_area_error(self):
        code, stdout, _ = run_helper({}, self.data_dir)
        self.assertEqual(code, 1)
        data = json.loads(stdout)
        self.assertFalse(data["ok"])
        self.assertEqual(data["error"], "trade_area must be an object")

    def test_empty_audience_error(self):
        payload = {**self.payload, "audience": []}
        code, stdout, _ = run_helper(payload, self.data_dir)
        self.assertEqual(code, 1)
        data = json.loads(stdout)
        self.assertFalse(data["ok"])
        self.assertIn("needs at least one condition", data["error"])

    def test_invalid_competitors_error(self):
        payload = {**self.payload, "competitors": "bad"}
        code, stdout, _ = run_helper(payload, self.data_dir)
        self.assertEqual(code, 1)
        data = json.loads(stdout)
        self.assertFalse(data["ok"])
        self.assertEqual(data["error"], "competitors must be a list")

    def test_invalid_json_stdin(self):
        result = subprocess.run(
            [sys.executable, str(JSON_EDIT / "mesh_population.py")],
            input=b"{not json",
            capture_output=True,
            cwd=ROOT,
        )
        self.assertEqual(result.returncode, 1)
        data = json.loads(result.stdout.decode("utf-8"))
        self.assertFalse(data["ok"])
        self.assertIn("error", data)

    def test_defaults_come_from_json_edit_stores_json(self):
        payload = {
            "trade_area": self.payload["trade_area"],
            "audience": self.payload["audience"],
        }
        code, stdout, stderr = run_helper(payload, self.data_dir)
        self.assertEqual(code, 0, stderr)
        data = json.loads(stdout)
        self.assertTrue(data["ok"])
        live = json.loads((JSON_EDIT / "stores.json").read_text(encoding="utf-8"))
        self.assertEqual(data["huff"]["competitorCount"], len(live.get("competitors", [])))
        self.assertEqual(
            data["huff"]["decay_beta_per_km"],
            live.get("huff", {}).get("decay_beta_per_km", 0.5),
        )


if __name__ == "__main__":
    unittest.main()
