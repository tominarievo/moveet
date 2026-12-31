import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
JSON_EDIT = ROOT / "json-edit"
if str(JSON_EDIT) not in sys.path:
    sys.path.insert(0, str(JSON_EDIT))

from mjedit import config as gen  # noqa: E402
from mjedit.population import full_audience_condition  # noqa: E402


class AudienceParsingTests(unittest.TestCase):
    def test_missing_audience_defaults_to_all_ages_and_sexes(self):
        self.assertEqual(
            gen.parse_audience(None, Path("stores.json")),
            [{"age_min": 0, "age_max": 120, "sex": "all", "daily_visit_rate": 1.0}],
        )

    def test_single_legacy_object(self):
        conditions = gen.parse_audience(
            {"age_min": 20, "age_max": 59, "sex": "all", "daily_visit_rate": 0.1},
            Path("stores.json"),
        )
        self.assertEqual(
            conditions,
            [{"age_min": 20, "age_max": 59, "sex": "all", "daily_visit_rate": 0.1}],
        )

    def test_list_of_or_conditions(self):
        raw = [
            {"age_min": 20, "age_max": 34, "sex": "female", "daily_visit_rate": 0.2},
            {"age_min": 50, "age_max": 64, "sex": "male", "daily_visit_rate": 0.1},
        ]
        self.assertEqual(gen.parse_audience(raw, Path("stores.json")), raw)

    def test_conditions_wrapper(self):
        raw = [{"age_min": 30, "age_max": 39, "sex": "male", "daily_visit_rate": 0.3}]
        self.assertEqual(
            gen.parse_audience({"conditions": raw}, Path("stores.json")), raw
        )

    def test_empty_object_uses_single_default_condition(self):
        self.assertEqual(
            gen.parse_audience({}, Path("stores.json")),
            [{"age_min": 0, "age_max": 120, "sex": "all", "daily_visit_rate": 1.0}],
        )

    def test_invalid_shapes_and_values_raise_system_exit(self):
        cases = [
            [],
            {"conditions": []},
            [{"age_min": 30, "age_max": 20}],
            [{"sex": "unknown"}],
            [{"daily_visit_rate": 1.5}],
            ["not-an-object"],
        ]
        for raw in cases:
            with self.subTest(raw=raw):
                with self.assertRaises(SystemExit):
                    gen.parse_audience(raw, Path("stores.json"))

    def test_full_audience_condition_only_for_single_unfiltered_condition(self):
        full = {"age_min": 0, "age_max": 120, "sex": "all", "daily_visit_rate": 0.1}
        self.assertEqual(full_audience_condition([full]), full)
        self.assertIsNone(full_audience_condition([{**full, "age_min": 1}]))
        self.assertIsNone(full_audience_condition([full, full]))


class ModeParsingTests(unittest.TestCase):
    def test_defaults_and_valid_values(self):
        self.assertEqual(gen.parse_mode(None, Path("stores.json")), {"car_share": 1.0})
        self.assertEqual(
            gen.parse_mode({"car_share": 0.7}, Path("stores.json")),
            {"car_share": 0.7},
        )

    def test_invalid_values(self):
        for raw in ({"car_share": -0.1}, {"car_share": 1.1}, {"car_share": "x"}, "bad"):
            with self.subTest(raw=raw):
                with self.assertRaises((SystemExit, ValueError)):
                    gen.parse_mode(raw, Path("stores.json"))

    def test_falsy_mode_defaults_to_full_car_share(self):
        self.assertEqual(gen.parse_mode([], Path("stores.json")), {"car_share": 1.0})


class TradeAreaParsingTests(unittest.TestCase):
    def test_radius(self):
        area = gen.parse_trade_area(
            {
                "trade_area": {
                    "type": "radius",
                    "center_lat": 36.68,
                    "center_lon": 137.29,
                    "radius_km": 5,
                }
            },
            Path("stores.json"),
        )
        self.assertEqual(area["type"], "radius")
        self.assertEqual(area["radius_km"], 5)

    def test_legacy_area_is_radius(self):
        area = gen.parse_trade_area(
            {"area": {"center_lat": 36.68, "center_lon": 137.29, "radius_km": 2}},
            Path("stores.json"),
        )
        self.assertEqual(area["type"], "radius")

    def test_geojson_polygon_and_feature_collection(self):
        polygon = {
            "type": "Polygon",
            "coordinates": [[[137.27, 36.67], [137.31, 36.67], [137.31, 36.71], [137.27, 36.71]]],
        }
        area = gen.parse_trade_area({"trade_area": polygon}, Path("stores.json"))
        self.assertEqual(area["type"], "polygon")
        self.assertEqual(area["geometry"]["type"], "Polygon")

        fc = {
            "type": "FeatureCollection",
            "features": [
                {"type": "Feature", "geometry": polygon},
                {
                    "type": "Feature",
                    "geometry": {
                        "type": "MultiPolygon",
                        "coordinates": [polygon["coordinates"]],
                    },
                },
            ],
        }
        area = gen.parse_trade_area({"trade_area": fc}, Path("stores.json"))
        self.assertEqual(area["type"], "multipolygon")
        self.assertEqual(len(area["geometry"]["coordinates"]), 2)

    def test_relative_path_is_resolved_from_config_parent(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            geo = {
                "type": "Polygon",
                "coordinates": [[[137.27, 36.67], [137.31, 36.67], [137.31, 36.71], [137.27, 36.71]]],
            }
            (root / "area.geojson").write_text(json.dumps(geo), encoding="utf-8")
            area = gen.parse_trade_area(
                {"trade_area": {"path": "area.geojson"}}, root / "stores.json"
            )
            self.assertEqual(area["type"], "polygon")

    def test_invalid_radius_and_missing_path(self):
        with self.assertRaises(SystemExit):
            gen.parse_trade_area(
                {"trade_area": {"type": "radius", "center_lat": 36, "center_lon": 137, "radius_km": 0}},
                Path("stores.json"),
            )
        with self.assertRaises(SystemExit):
            gen.parse_trade_area(
                {"trade_area": {"path": "does-not-exist.geojson"}},
                Path("stores.json"),
            )


class LoadStoresTests(unittest.TestCase):
    def test_load_fixture_stores(self):
        path = JSON_EDIT / "tests" / "fixtures" / "stores.fixture.json"
        stores = gen.load_stores(path)
        self.assertEqual(stores.area["type"], "radius")
        self.assertEqual(stores.target["id"], "fixture_target")
        self.assertEqual(len(stores.competitors), 2)
        self.assertEqual(stores.huff["decay_beta_per_km"], 0.5)
        self.assertEqual(stores.scale, 5.0)
        self.assertEqual(stores.excluded, set())
        self.assertEqual(len(stores.audience), 2)
        self.assertEqual(stores.mode["car_share"], 0.8)

    def test_invalid_store_coordinates_raise(self):
        cfg = json.loads(
            (JSON_EDIT / "tests" / "fixtures" / "stores.fixture.json").read_text(
                encoding="utf-8"
            )
        )
        cfg["competitors"][0]["lat"] = "bad"
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "stores.json"
            path.write_text(json.dumps(cfg), encoding="utf-8")
            with self.assertRaises(SystemExit):
                gen.load_stores(path)


if __name__ == "__main__":
    unittest.main()
