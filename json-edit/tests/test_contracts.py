import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
JSON_EDIT = ROOT / "json-edit"
if str(JSON_EDIT) not in sys.path:
    sys.path.insert(0, str(JSON_EDIT))

from mjedit import config  # noqa: E402


class SharedContractFixtureTests(unittest.TestCase):
    def test_audience_contract_cases(self):
        cases = json.loads(
            (JSON_EDIT / "tests" / "fixtures" / "contracts" / "config_cases.json").read_text(
                encoding="utf-8"
            )
        )["audience"]
        self.assertGreater(len(cases), 0)
        for case in cases:
            with self.subTest(case=case["name"]):
                if case["valid"]:
                    parsed = config.parse_audience(case["input"], Path("stores.json"))
                    self.assertEqual(len(parsed), case["count"])
                else:
                    with self.assertRaises(SystemExit):
                        config.parse_audience(case["input"], Path("stores.json"))


if __name__ == "__main__":
    unittest.main()
