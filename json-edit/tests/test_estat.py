import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
JSON_EDIT = ROOT / "json-edit"
FIXTURES = JSON_EDIT / "tests" / "fixtures"
if str(JSON_EDIT) not in sys.path:
    sys.path.insert(0, str(JSON_EDIT))

from mjedit import estat as estat  # noqa: E402
from mjedit import paths as paths  # noqa: E402


class EstatFixtureTests(unittest.TestCase):
    def setUp(self):
        self.area = {
            "type": "radius",
            "center_lat": 36.67708333333333,
            "center_lon": 137.290625,
            "radius_km": 1.5,
        }

    def test_parse_count(self):
        self.assertEqual(estat.parse_count(""), 0)
        self.assertEqual(estat.parse_count("*"), 0)
        self.assertEqual(estat.parse_count("-"), 0)
        self.assertEqual(estat.parse_count("123"), 123)
        self.assertEqual(estat.parse_count("123.6"), 124)
        self.assertEqual(estat.parse_count("-5"), 0)

    def test_decode_mesh_center(self):
        lat, lon = estat.decode_mesh_center("553702131")
        self.assertAlmostEqual(lat, 36.67708333333333, places=9)
        self.assertAlmostEqual(lon, 137.290625, places=9)
        self.assertIsNone(estat.decode_mesh_center("123"))
        self.assertIsNone(estat.decode_mesh_center("abcdefghi"))

    def test_read_mesh_rows_fixture(self):
        rows = estat.read_mesh_rows(
            FIXTURES / "estat" / "tblT001141H16.txt",
            paths.SOURCES["population"]["field"],
            self.area,
        )
        self.assertEqual(len(rows), 28)
        self.assertEqual([r["mesh_code"] for r in rows], sorted(r["mesh_code"] for r in rows))
        self.assertGreater(sum(r["raw"] for r in rows), 0)
        with self.assertRaises(SystemExit):
            estat.read_mesh_rows(
                FIXTURES / "estat" / "tblT001141H16.txt", "NO_SUCH_FIELD", self.area
            )

    def test_read_age_sex_fixture(self):
        rows = estat.read_age_sex_rows(
            FIXTURES / "estat" / "tblT001173H16.txt", self.area
        )
        self.assertEqual(len(rows), 28)
        sample = rows["553702131"]
        for sex in ("total", "male", "female"):
            self.assertEqual(len(sample[sex]), len(paths.AGE_BANDS))


if __name__ == "__main__":
    unittest.main()
