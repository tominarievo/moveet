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
GOLDEN = JSON_EDIT / "tests" / "golden" / "baseline"
NAME = "fixture-scenario"


def normalize_summary(data):
    normalized = dict(data)
    normalized["generatedAt"] = "<generatedAt>"
    return normalized


class GenerateGoldenTests(unittest.TestCase):
    def test_fixture_generation_matches_baseline(self):
        published = ROOT / "apps" / "ui" / "public" / "json-edit" / "data" / "summary.json"
        published_mtime = published.stat().st_mtime_ns if published.exists() else None
        with tempfile.TemporaryDirectory() as tmp:
            out_dir = Path(tmp) / "out"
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
                    "--no-publish",
                    "--no-commute-od",
                    "--name",
                    NAME,
                ],
                cwd=ROOT,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
            )
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            self.assertEqual(
                json.loads((out_dir / f"{NAME}.json").read_text(encoding="utf-8")),
                json.loads((GOLDEN / f"{NAME}.json").read_text(encoding="utf-8")),
            )
            for suffix in ("-trips.csv", "-shares.csv"):
                with open(out_dir / f"{NAME}{suffix}", encoding="utf-8", newline="") as f:
                    actual_rows = list(csv.reader(f))
                with open(GOLDEN / f"{NAME}{suffix}", encoding="utf-8", newline="") as f:
                    expected_rows = list(csv.reader(f))
                self.assertEqual(actual_rows, expected_rows, suffix)
            self.assertEqual(
                normalize_summary(
                    json.loads((out_dir / f"{NAME}-summary.json").read_text(encoding="utf-8"))
                ),
                normalize_summary(
                    json.loads((GOLDEN / f"{NAME}-summary.json").read_text(encoding="utf-8"))
                ),
            )
            self.assertEqual(
                (out_dir / f"{NAME}.meta.md").read_text(encoding="utf-8").replace("\r\n", "\n"),
                (GOLDEN / f"{NAME}.meta.md").read_text(encoding="utf-8").replace("\r\n", "\n"),
            )
            current_mtime = published.stat().st_mtime_ns if published.exists() else None
            self.assertEqual(current_mtime, published_mtime)


if __name__ == "__main__":
    unittest.main()
