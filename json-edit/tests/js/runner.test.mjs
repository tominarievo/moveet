import test from "node:test";
import assert from "node:assert/strict";

const elements = new Map();
const element = () => ({
  style: {},
  textContent: "",
  innerHTML: "",
  childNodes: [],
  append() {},
  appendChild(child) {
    this.childNodes.push(child);
  },
});
globalThis.document = {
  getElementById(id) {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  },
  createElement: element,
};
const { showRunResult } = await import("../../web/js/runner.js");

const scenario = { name: "Toyama" };
const metrics = {
  vehicles: { count: 752, avgSpeedKph: 31.08 },
  traffic: {
    vehicleWeight: 1,
    roads: [
      {
        name: "国道8号",
        level: "heavy",
        meanSpeedKph: 12,
        freeFlowKph: 48,
        speedRatio: 0.25,
        vehicles: 554,
      },
    ],
  },
};

/** Answers like the simulator, which leaves the metrics out of the list of runs. */
function serve(runs) {
  const requests = [];
  elements.clear();
  globalThis.fetch = async (url) => {
    const { pathname } = new URL(url);
    requests.push(pathname);
    const run = runs.find((r) => pathname === `/scenarios/runs/${encodeURIComponent(r.id)}`);
    const body =
      pathname === "/scenarios/runs" ? { runs: runs.map(({ metrics: _, ...r }) => r) } : run;
    return {
      ok: body !== undefined,
      status: body ? 200 : 404,
      text: async () => JSON.stringify(body ?? { error: "not found" }),
    };
  };
  return requests;
}

const text = (id) => elements.get(id)?.textContent ?? "";

test("the latest result shows the vehicles and roads of the newest run", async () => {
  const requests = serve([
    { id: "run/2", scenario, verdict: "passed", metrics },
    { id: "run/1", scenario, verdict: "failed", metrics },
  ]);
  await showRunResult();
  assert.deepEqual(requests, ["/scenarios/runs", "/scenarios/runs/run%2F2"]);
  assert.match(text("result-meta"), /verdict=passed \/ vehicles=752 \/ avg=31\.1 km\/h/);
  assert.match(elements.get("result-roads").innerHTML, /国道8号/);
});

test("the result of a given run is fetched without the list", async () => {
  const requests = serve([{ id: "a", scenario, verdict: "passed", metrics }]);
  await showRunResult("a");
  assert.deepEqual(requests, ["/scenarios/runs/a"]);
  assert.match(text("result-meta"), /vehicles=752/);
});

test("without any run the result stays hidden", async () => {
  const requests = serve([]);
  await showRunResult();
  assert.deepEqual(requests, ["/scenarios/runs"]);
  assert.equal(elements.has("result-card"), false);
});
