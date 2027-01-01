import { api } from "./api.js";
import { log } from "./dom.js";
import { renderRunResult } from "./summary.js";

let loadedScenario = null;
let liveResultTimer = null;

async function latestRun() {
  const list = await api("/scenarios/runs?limit=5");
  const runs = list.runs || [];
  const run =
    runs.find((r) => loadedScenario && r.scenario.name === loadedScenario.name) || runs[0];
  // The list leaves out the metrics, so get the run itself.
  return run ? api("/scenarios/runs/" + encodeURIComponent(run.id)) : null;
}
export async function showRunResult(runId) {
  try {
    const run = runId
      ? await api("/scenarios/runs/" + encodeURIComponent(runId))
      : await latestRun();
    if (!run) {
      log("実行結果がまだありません", "warn");
      return;
    }
    renderRunResult(run);
    log(`結果表示: ${run.scenario.name} verdict=${run.verdict}`, "ok");
  } catch (e) {
    log("結果表示失敗: " + e.message, "err");
  }
}
async function pollLiveResult() {
  clearTimeout(liveResultTimer);
  try {
    const st = await api("/scenarios/status");
    if (st.state === "running" || st.state === "paused") {
      liveResultTimer = setTimeout(pollLiveResult, 3000);
      return;
    }
    if (st.eventsExecuted > 0) {
      await showRunResult();
      log("Live 実行完了。結果を表示しました。", "ok");
    }
  } catch (e) {
    liveResultTimer = setTimeout(pollLiveResult, 5000);
  }
}
async function fetchScenario() {
  const res = await fetch("/json-edit/data/scenario.json", { cache: "no-store" });
  if (!res.ok)
    throw new Error("data/scenario.json を取得できません。generate.py を実行してください");
  return res.json();
}
export async function loadScenario() {
  const scenario = await fetchScenario();
  const res = await api("/scenarios/load", { method: "POST", body: JSON.stringify(scenario) });
  loadedScenario = scenario;
  log(
    `読込完了: ${res.scenario.name} (${res.scenario.eventCount} events, ${res.scenario.duration}s)`,
    "ok"
  );
  return res;
}
export async function checkMap() {
  const maps = await api("/maps");
  const active = maps.activeId;
  document.getElementById("map-pill").textContent = `active map: ${active}`;
  if (active !== "toyama-5km") {
    throw new Error(`active map が ${active} です。toyama-5km に切り替えてください`);
  }
}
export async function startLive(speedMultiplier) {
  setBusy(true);
  try {
    await checkMap();
    await loadScenario();
    const body = { vehicles: 0 };
    if (speedMultiplier && speedMultiplier > 1) body.speedMultiplier = speedMultiplier;
    const status = await api("/scenarios/start", { method: "POST", body: JSON.stringify(body) });
    log(
      `Live 開始: state=${status.state}, vehicles=0 リセット済み, tempo=${speedMultiplier || 1}×`,
      "ok"
    );
    log("地図を見るには http://localhost:5012/ を開き、Tempo を下げて観察してください", "warn");
    pollLiveResult();
  } catch (e) {
    log("Live 開始失敗: " + e.message, "err");
  } finally {
    setBusy(false);
  }
}
export async function runRepeatable() {
  setBusy(true);
  try {
    await loadScenario();
    await api("/scenarios/repeatable-run", {
      method: "POST",
      body: JSON.stringify({ seed: 1, vehicles: 0 }),
    });
    log("Repeatable 実行を開始しました（バックグラウンド）");
    pollRepeatable();
  } catch (e) {
    log("Repeatable 開始失敗: " + e.message, "err");
    setBusy(false);
  }
}
let pollTimer = null;
async function pollRepeatable() {
  clearTimeout(pollTimer);
  try {
    const st = await api("/scenarios/repeatable-run");
    if (st.state === "running") {
      log(`Repeatable 実行中: ${st.scenario} (${Math.round((st.progress || 0) * 100)}%)`);
      pollTimer = setTimeout(pollRepeatable, 1000);
      return;
    }
    if (st.state === "completed") {
      log(
        `Repeatable 完了: verdict=${st.verdict}, runId=${st.runId}`,
        st.verdict === "passed" ? "ok" : "warn"
      );
      if (st.runId) await showRunResult(st.runId);
    } else if (st.state === "failed") {
      log("Repeatable 失敗: " + (st.error || "unknown"), "err");
    } else if (st.state === "idle") {
      log("Repeatable: idle");
    }
    setBusy(false);
  } catch (e) {
    log("Repeatable 状態取得失敗: " + e.message, "err");
    setBusy(false);
  }
}
export async function showStatus() {
  try {
    const [sc, sim, maps] = await Promise.all([
      api("/scenarios/status"),
      api("/status"),
      api("/maps"),
    ]);
    document.getElementById("map-pill").textContent = `active map: ${maps.activeId}`;
    log(
      `scenario=${sc.state}${sc.scenario ? " / " + sc.scenario.name : ""}, elapsed=${Math.round(sc.elapsed || 0)}s, event=${sc.eventsExecuted}/${sc.scenario ? sc.scenario.eventCount : "-"}, simRunning=${sim.running}, hour=${sim.clock && sim.clock.hour}`
    );
  } catch (e) {
    log("状態確認失敗: " + e.message, "err");
  }
}
function setBusy(busy) {
  for (const id of ["btn-load", "btn-live", "btn-live-slow", "btn-repeat"]) {
    document.getElementById(id).disabled = busy;
  }
}
