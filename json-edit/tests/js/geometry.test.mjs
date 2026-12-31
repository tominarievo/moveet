import test from "node:test";
import assert from "node:assert/strict";
import { rebasePresetPathForActive } from "../../web/js/geometry.js";

test("rebasePresetPathForActive preserves relative GeoJSON bases", () => {
  assert.equal(rebasePresetPathForActive("area.geojson"), "configs/area.geojson");
  assert.equal(rebasePresetPathForActive("./nested/../area.geojson"), "configs/area.geojson");
  assert.equal(rebasePresetPathForActive("../shared/area.geojson"), "shared/area.geojson");
  assert.equal(rebasePresetPathForActive("/abs/area.geojson"), "/abs/area.geojson");
  assert.equal(rebasePresetPathForActive("C:\\abs\\area.geojson"), "C:\\abs\\area.geojson");
});
