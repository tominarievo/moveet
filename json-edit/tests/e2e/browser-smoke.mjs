// Real-browser regression test for json-edit population requests:
// - aborts stale requests and ignores old responses
// - retries a failed population request once for the same conditions
// It serves json-edit/web with a small mock API, launches headless Chrome,
// and drives the page through CDP. No external network access is used.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../../..");
const webRoot = path.join(repoRoot, "json-edit", "web");
const fixtureStores = JSON.parse(
  fs.readFileSync(
    path.join(repoRoot, "json-edit", "tests", "fixtures", "stores.fixture.json"),
    "utf-8"
  )
);
const fixtureSummary = JSON.parse(
  fs.readFileSync(
    path.join(
      repoRoot,
      "json-edit",
      "tests",
      "golden",
      "baseline",
      "fixture-scenario-summary.json"
    ),
    "utf-8"
  )
);

const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

const state = {
  requests: [],
  holdBeta: null,
  failOnceBeta: null,
  failPolygonBeta: null,
};

function visitorsFor(beta) {
  return Math.round(100 + beta * 1000);
}

function populationResponse(body, targetVisitors) {
  const beta = body?.huff?.decay_beta_per_km ?? 0;
  return {
    ok: true,
    population: 12323,
    eligiblePopulation: 2549,
    estimatedDailyVisitors: 387.2,
    estimatedTargetDailyVisitors: targetVisitors,
    targetShare: 0.2,
    targetShareMin: 0.1,
    targetShareMax: 0.3,
    averageVisitRate: 0.15,
    eligibleShare: 0.2,
    populationMeshes: 28,
    audience: body.audience,
    huff: {
      decay_beta_per_km: beta,
      targetStore: fixtureStores.target_store.name,
      competitorCount: fixtureStores.competitors.length,
    },
    conditionBreakdown: [],
  };
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const pathname = url.pathname;
    if (req.method === "POST" && pathname === "/json-edit/api/population") {
      let raw = "";
      req.on("data", (chunk) => {
        raw += chunk.toString();
      });
      req.on("end", () => {
        const body = JSON.parse(raw);
        const beta = body?.huff?.decay_beta_per_km ?? 0;
        const record = { beta, aborted: false, responded: false };
        state.requests.push(record);
        res.on("close", () => {
          if (!res.writableEnded) record.aborted = true;
        });
        const finish = () => {
          if (record.responded || res.destroyed) return;
          record.responded = true;
          if (
            state.failOnceBeta === beta ||
            (state.failPolygonBeta === beta && body.trade_area.coordinates[0][0][0] > 137.3)
          ) {
            state.failOnceBeta = null;
            res.statusCode = 500;
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify({ ok: false, error: "temporary failure" }));
            return;
          }
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(
            JSON.stringify(
              populationResponse(body, state.holdBeta === beta ? 999 : visitorsFor(beta))
            )
          );
        };
        if (state.holdBeta === beta) {
          record.held = true;
          record.release = () => {
            state.holdBeta = null;
            finish();
          };
        } else {
          setTimeout(finish, 10);
        }
      });
      return;
    }
    if (pathname === "/json-edit/api/config") {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ ok: true, path: "json-edit/stores.json", config: fixtureStores }));
      return;
    }
    if (pathname === "/json-edit/api/configs") {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ ok: true, configs: [] }));
      return;
    }
    if (pathname === "/json-edit/data/summary.json") {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify(fixtureSummary));
      return;
    }
    if (pathname === "/json-edit/data/scenario.json") {
      res.statusCode = 404;
      res.end();
      return;
    }
    let relative =
      pathname === "/json-edit" || pathname === "/json-edit/"
        ? "index.html"
        : pathname.replace(/^\/json-edit\//, "");
    const filePath = path.resolve(webRoot, relative);
    if (
      !filePath.startsWith(webRoot + path.sep) ||
      !fs.existsSync(filePath) ||
      !fs.statSync(filePath).isFile()
    ) {
      res.statusCode = 404;
      res.end("not found");
      return;
    }
    res.setHeader("Content-Type", mime[path.extname(filePath)] ?? "application/octet-stream");
    res.end(fs.readFileSync(filePath));
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function findChrome() {
  const candidates = [
    process.env.CHROME_BIN,
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/opt/google/chrome/chrome",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  ].filter(Boolean);
  return candidates.find((candidate) => fs.existsSync(candidate));
}

async function waitFor(fn, timeoutMs = 10000, interval = 100) {
  const start = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - start > timeoutMs) throw new Error("timed out waiting for condition");
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}

async function connectCdp(port) {
  const deadline = Date.now() + 15000;
  let page;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json`);
      const tabs = await response.json();
      page = tabs.find((tab) => tab.type === "page");
      if (page) break;
    } catch {
      // Chrome is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  assert.ok(page, "Chrome CDP page did not start");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  let nextId = 0;
  const pending = new Map();
  const exceptions = [];
  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve } = pending.get(message.id);
      pending.delete(message.id);
      resolve(message);
    } else if (message.method === "Runtime.exceptionThrown") {
      exceptions.push(message.params?.exceptionDetails?.exception?.description ?? "exception");
    }
  });
  const call = (method, params = {}) =>
    new Promise((resolve) => {
      const id = ++nextId;
      pending.set(id, { resolve });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const response = await call("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (response.result?.exceptionDetails) {
      throw new Error(
        response.result.exceptionDetails.exception?.description ?? "evaluation failed"
      );
    }
    return response.result?.result?.value;
  };
  await call("Runtime.enable");
  return { ws, evaluate, exceptions };
}

async function run() {
  const server = await startServer();
  const serverPort = server.address().port;
  const chrome = findChrome();
  assert.ok(chrome, "Chrome/Chromium not found (set CHROME_BIN)");
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "json-edit-chrome-"));
  const debugPort = 9300 + Math.floor(Math.random() * 400);
  const proc = spawn(
    chrome,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--no-first-run",
      `--user-data-dir=${profile}`,
      `--remote-debugging-port=${debugPort}`,
      `http://127.0.0.1:${serverPort}/json-edit/`,
    ],
    { stdio: "ignore" }
  );
  try {
    const { ws, evaluate, exceptions } = await connectCdp(debugPort);
    const targetText = () =>
      evaluate("document.querySelector('.population-window-target strong')?.textContent ?? ''");
    await waitFor(async () => (await targetText()).includes(`${visitorsFor(0.5)} 人/日`));

    // Abort stale request: hold beta=0.2, start beta=0.4, then release stale beta=0.2.
    state.holdBeta = 0.2;
    await evaluate(`(() => {
      const el = document.getElementById("huff-beta");
      el.focus(); el.value = "0.2";
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      el.blur();
    })()`);
    const held = await waitFor(() =>
      state.requests.find((request) => request.beta === 0.2 && request.held)
    );
    await evaluate(`(() => {
      const el = document.getElementById("huff-beta");
      el.focus(); el.value = "0.4";
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      el.blur();
    })()`);
    await waitFor(async () => (await targetText()).includes(`${visitorsFor(0.4)} 人/日`));
    await waitFor(() => held.aborted);
    if (held.release) held.release();
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.equal(await targetText(), `${visitorsFor(0.4)} 人/日`);
    assert.ok(
      !state.requests.some((request) => request.beta === 0.5 && request.aborted),
      "initial request should have completed normally"
    );

    // Retry once after a temporary failure for the same condition key.
    state.failOnceBeta = 0.33;
    await evaluate(`(() => {
      const el = document.getElementById("huff-beta");
      el.focus(); el.value = "0.33";
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      el.blur();
    })()`);
    await waitFor(async () => (await targetText()).includes(`${visitorsFor(0.33)} 人/日`), 6000);
    const retryRequests = state.requests.filter((request) => request.beta === 0.33);
    assert.equal(retryRequests.length, 2, "failed population request should be retried once");

    // Redrawing the map while an identical request is pending must not abort it.
    state.holdBeta = 0.25;
    await evaluate(`(() => {
      const el = document.getElementById("huff-beta");
      el.value = "0.25";
      el.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    const unchanged = await waitFor(() => state.requests.find((r) => r.beta === 0.25 && r.held));
    await evaluate('document.getElementById("map-fit").click()');
    await new Promise((resolve) => setTimeout(resolve, 600));
    assert.equal(unchanged.aborted, false, "map redraw must preserve in-flight population request");
    assert.equal(state.requests.filter((r) => r.beta === 0.25).length, 1);
    unchanged.release();
    await waitFor(async () => (await targetText()).includes(`${visitorsFor(0.25)} 人/日`));

    // A successful polygon must not reset the retry budget of a failing sibling.
    state.failPolygonBeta = 0.36;
    await evaluate(`(() => {
      document.getElementById("area-geojson").value = JSON.stringify({
        type: "MultiPolygon", coordinates: [
          [[[137.28,36.67],[137.29,36.67],[137.29,36.68],[137.28,36.67]]],
          [[[137.32,36.67],[137.33,36.67],[137.33,36.68],[137.32,36.67]]]
        ]
      });
      document.getElementById("huff-beta").value = "0.36";
      const type = document.getElementById("area-type");
      type.value = "polygon";
      type.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await waitFor(() => state.requests.filter((r) => r.beta === 0.36).length >= 4, 6000);
    await new Promise((resolve) => setTimeout(resolve, 1800));
    assert.equal(
      state.requests.filter((r) => r.beta === 0.36).length,
      4,
      "two polygons must make at most one batch retry"
    );
    assert.ok(
      await evaluate(
        'document.querySelector(".population-window-value.err") !== null || [...document.querySelectorAll(".population-window")].some(el => el.textContent.includes("計算失敗"))'
      )
    );

    // Exercise the real browser timeout path without waiting 65 seconds twice.
    state.holdBeta = 0.27;
    await evaluate(`(() => {
      window.originalPopulationTimeout = AbortSignal.timeout;
      AbortSignal.timeout = ms => window.originalPopulationTimeout.call(AbortSignal, ms === 65000 ? 100 : ms);
      document.getElementById("huff-beta").value = "0.27";
      const type = document.getElementById("area-type");
      type.value = "radius";
      type.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await waitFor(
      () => state.requests.filter((r) => r.beta === 0.27 && r.aborted).length === 2,
      6000
    );
    await waitFor(async () =>
      (await evaluate('document.getElementById("map-population-windows").textContent')).includes(
        "時間内に完了"
      )
    );
    await new Promise((resolve) => setTimeout(resolve, 1300));
    assert.equal(state.requests.filter((r) => r.beta === 0.27).length, 2);
    await evaluate(
      "AbortSignal.timeout = window.originalPopulationTimeout; delete window.originalPopulationTimeout"
    );
    assert.equal(exceptions.length, 0, `browser exceptions: ${exceptions.join("; ")}`);
    console.log(
      "browser-smoke: ok (initial, abort/stale-response, retry, redraw, bounded multi-polygon retry, timeout) requests=" +
        state.requests.length
    );
    ws.close();
  } finally {
    proc.kill();
    await new Promise((resolve) => {
      if (proc.exitCode !== null) {
        resolve();
        return;
      }
      proc.once("exit", resolve);
      setTimeout(resolve, 1500);
    });
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // Windows may keep a Chrome profile file open briefly after exit.
    }
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
