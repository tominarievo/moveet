import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
JSON_EDIT = ROOT / "json-edit"
if str(JSON_EDIT) not in sys.path:
    sys.path.insert(0, str(JSON_EDIT))

from mjedit.publish import publish_outputs  # noqa: E402


class PublishTests(unittest.TestCase):
    def test_publishes_web_assets_and_data_without_deleting_unrelated_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            out = root / "out"
            out.mkdir()
            scenario_path = out / "scenario.json"
            trips_csv = out / "trips.csv"
            shares_csv = out / "shares.csv"
            meta_path = out / "meta.md"
            scenario_path.write_text('{"events": []}\n', encoding="utf-8")
            trips_csv.write_text("a,b\n1,2\n", encoding="utf-8")
            shares_csv.write_text("c,d\n3,4\n", encoding="utf-8")
            meta_path.write_text("# meta\n", encoding="utf-8")
            web_dir = root / "web"
            (web_dir / "js").mkdir(parents=True)
            (web_dir / "index.html").write_text("<html></html>\n", encoding="utf-8")
            (web_dir / "styles.css").write_text("body{}\n", encoding="utf-8")
            (web_dir / "js" / "main.js").write_text("console.log(1);\n", encoding="utf-8")
            publish_dir = root / "public"
            (publish_dir / "data").mkdir(parents=True)
            (publish_dir / "unrelated.txt").write_text("keep\n", encoding="utf-8")
            (publish_dir / "data" / "unrelated.json").write_text("{}", encoding="utf-8")

            summary = {"name": "x", "counts": {"totalKept": 0}}
            result = publish_outputs(
                publish_dir,
                scenario_path=scenario_path,
                trips_csv=trips_csv,
                shares_csv=shares_csv,
                meta_path=meta_path,
                summary=summary,
                web_dir=web_dir,
            )
            self.assertEqual(result, publish_dir.resolve())
            self.assertEqual(
                (publish_dir / "index.html").read_text(encoding="utf-8"),
                "<html></html>\n",
            )
            self.assertEqual(
                (publish_dir / "styles.css").read_text(encoding="utf-8"), "body{}\n"
            )
            self.assertEqual(
                (publish_dir / "js" / "main.js").read_text(encoding="utf-8"),
                "console.log(1);\n",
            )
            self.assertEqual(
                json.loads((publish_dir / "data" / "summary.json").read_text(encoding="utf-8")),
                summary,
            )
            self.assertEqual(
                (publish_dir / "data" / "scenario.json").read_text(encoding="utf-8"),
                '{"events": []}\n',
            )
            self.assertEqual(
                (publish_dir / "unrelated.txt").read_text(encoding="utf-8"), "keep\n"
            )
            self.assertTrue((publish_dir / "data" / "unrelated.json").exists())

    def test_actual_web_assets_include_entrypoint_and_modules(self):
        with tempfile.TemporaryDirectory() as tmp:
            publish_dir = Path(tmp) / "public"
            out = Path(tmp) / "out"
            out.mkdir()
            files = {}
            for name in ("scenario.json", "trips.csv", "shares.csv", "meta.md"):
                path = out / name
                path.write_text("x\n", encoding="utf-8")
                files[name] = path
            publish_outputs(
                publish_dir,
                scenario_path=files["scenario.json"],
                trips_csv=files["trips.csv"],
                shares_csv=files["shares.csv"],
                meta_path=files["meta.md"],
                summary={},
            )
            for relative in ("index.html", "styles.css", "js/main.js", "js/editor.js"):
                self.assertTrue((publish_dir / relative).is_file(), relative)


if __name__ == "__main__":
    unittest.main()
