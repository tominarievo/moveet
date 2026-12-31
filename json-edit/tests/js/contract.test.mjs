import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseAudienceContract, validateAudienceCondition } from "../../web/js/contract.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = path.resolve(here, "../fixtures/contracts/config_cases.json");

test("shared audience contract cases match Python contract fixture", () => {
  const cases = JSON.parse(fs.readFileSync(fixture, "utf-8")).audience;
  assert.ok(cases.length > 0);
  for (const entry of cases) {
    const result = parseAudienceContract(entry.input);
    assert.equal(result.ok, entry.valid, entry.name);
    if (entry.valid) {
      assert.equal(result.conditions.length, entry.count, entry.name);
    }
  }
});

test("validateAudienceCondition rejects invalid individual conditions", () => {
  assert.equal(
    validateAudienceCondition({ age_min: 20, age_max: 59, sex: "all", daily_visit_rate: 0.1 }),
    null
  );
  assert.match(validateAudienceCondition({ age_min: 60, age_max: 20 }), /年齢/);
  assert.match(validateAudienceCondition({ sex: "other" }), /性別/);
  assert.match(validateAudienceCondition({ daily_visit_rate: 2 }), /来店率/);
});
