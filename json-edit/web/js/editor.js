import { API } from "./api.js";
import { esc, log } from "./dom.js";
import {
  circlePoint,
  coordNum,
  haversineKmJs,
  pointInPolygonLonLat,
  pointInRingLonLat,
  polygonsFromGeoJson,
  polygonsToGeoJson,
  rebasePresetPathForActive,
} from "./geometry.js";
import { renderSummary } from "./summary.js";
import { validateAudienceCondition } from "./contract.js";
import {
  checkMap,
  loadScenario,
  runRepeatable,
  showRunResult,
  showStatus,
  startLive,
} from "./runner.js";
import { createHistory } from "./history.js";
import { editorState, mapState } from "./state.js";

const MAP_API = API;
const history = createHistory({ limit: 50 });

function setEditorStatus(message, cls) {
  const el = document.getElementById("editor-status");
  el.textContent = message;
  el.className = `status-line${cls ? " " + cls : ""}`;
}
function markDirty() {
  if (!restoringHistory) syncEditorDraft();
  if (editorState.dirty) return;
  editorState.dirty = true;
  setEditorStatus("変更あり（未保存）", "warn");
}

let restoringHistory = false;
let pendingFormSnapshot = null;
let pendingFormTarget = null;
let pendingFormRecorded = false;

function cloneJson(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}
function fieldValue(id) {
  return document.getElementById(id).value;
}

// Raw, unvalidated draft read from the form. Empty/intermediate strings are
// preserved verbatim and are never parsed here.
function captureEditorDraft() {
  const competitors = [...document.querySelectorAll("#competitor-rows .competitor-row")].map(
    (row) => ({
      source: row.dataset.source || "",
      values: Object.fromEntries(
        [...row.querySelectorAll("[data-field]")].map((input) => [input.dataset.field, input.value])
      ),
    })
  );
  const draft = {
    target: {
      id: fieldValue("target-id"),
      name: fieldValue("target-name"),
      lat: fieldValue("target-lat"),
      lon: fieldValue("target-lon"),
      attractiveness: fieldValue("target-attractiveness"),
    },
    area: {
      type: areaType(),
      centerLat: fieldValue("area-center-lat"),
      centerLon: fieldValue("area-center-lon"),
      radiusKm: fieldValue("area-radius-km"),
      follow: document.getElementById("area-follow-target").checked,
      geojson: fieldValue("area-geojson"),
      path: fieldValue("area-path"),
    },
    audienceConditions: [...document.querySelectorAll("#audience-conditions .condition-row")].map(
      (row) => ({
        values: Object.fromEntries(
          [...row.querySelectorAll("[data-field]")].map((input) => [
            input.dataset.field,
            input.value,
          ])
        ),
      })
    ),
    carShare: fieldValue("car-share"),
    advanced: {
      beta: fieldValue("huff-beta"),
      detourGamma: fieldValue("huff-detour-gamma"),
      scale: fieldValue("scale"),
      exclude: fieldValue("exclude-meshes"),
    },
    competitors,
    polygons: cloneJson(mapState.polygons),
    draftRing: cloneJson(mapState.draftRing),
    pathPolygons: cloneJson(mapState.pathPolygons),
  };
  editorState.draft = cloneJson(draft);
  return draft;
}
function takeEditorSnapshot() {
  return captureEditorDraft();
}
function syncEditorDraft() {
  if (!restoringHistory) captureEditorDraft();
}
function restoreEditorSnapshot(snapshot) {
  restoringHistory = true;
  try {
    document.getElementById("target-id").value = snapshot.target.id;
    document.getElementById("target-name").value = snapshot.target.name;
    document.getElementById("target-lat").value = snapshot.target.lat;
    document.getElementById("target-lon").value = snapshot.target.lon;
    document.getElementById("target-attractiveness").value = snapshot.target.attractiveness;
    document.getElementById("area-type").value = snapshot.area.type;
    document.getElementById("area-center-lat").value = snapshot.area.centerLat;
    document.getElementById("area-center-lon").value = snapshot.area.centerLon;
    document.getElementById("area-radius-km").value = snapshot.area.radiusKm;
    document.getElementById("area-follow-target").checked = snapshot.area.follow;
    document.getElementById("area-geojson").value = snapshot.area.geojson;
    document.getElementById("area-path").value = snapshot.area.path;
    const audienceContainer = document.getElementById("audience-conditions");
    audienceContainer.innerHTML = "";
    (snapshot.audienceConditions || []).forEach((condition) => {
      addAudienceConditionRow(condition.values || {});
    });
    renumberAudienceConditions();
    document.getElementById("car-share").value = snapshot.carShare;
    document.getElementById("huff-beta").value = snapshot.advanced.beta;
    document.getElementById("huff-detour-gamma").value = snapshot.advanced.detourGamma;
    document.getElementById("scale").value = snapshot.advanced.scale;
    document.getElementById("exclude-meshes").value = snapshot.advanced.exclude;
    const container = document.getElementById("competitor-rows");
    container.innerHTML = "";
    snapshot.competitors.forEach((competitor) => {
      const values = competitor.values;
      addCompetitorRow({
        id: values.id || "",
        name: values.name || "",
        lat: values.lat || "",
        lon: values.lon || "",
        attractiveness: values.attractiveness || 1,
        source: competitor.source || "",
      });
    });
    mapState.polygons = cloneJson(snapshot.polygons) || [];
    mapState.draftRing = cloneJson(snapshot.draftRing);
    mapState.pathPolygons = cloneJson(snapshot.pathPolygons) || [];
    editorState.draft = cloneJson(snapshot);
    updateAreaVisibility();
    if (areaType() === "polygon") updatePolygonInfo();
    requestMapDraw();
  } finally {
    restoringHistory = false;
  }
}
function resetPendingFormEdit() {
  pendingFormSnapshot = null;
  pendingFormTarget = null;
  pendingFormRecorded = false;
}
function updateHistoryButtons() {
  const undo = document.getElementById("editor-undo");
  const redo = document.getElementById("editor-redo");
  if (undo) undo.disabled = !history.canUndo();
  if (redo) redo.disabled = !history.canRedo();
}
function clearEditorHistory() {
  history.clear();
  resetPendingFormEdit();
  updateHistoryButtons();
}
function recordUndoSnapshot(snapshot = takeEditorSnapshot()) {
  if (restoringHistory) return;
  history.push(snapshot);
  updateHistoryButtons();
}
function undoEditor() {
  if (!history.canUndo()) return;
  const snapshot = history.undo(takeEditorSnapshot());
  if (!snapshot) return;
  restoreEditorSnapshot(snapshot);
  editorState.dirty = true;
  resetPendingFormEdit();
  updateHistoryButtons();
  setEditorStatus("元に戻しました（Undo）", "warn");
}
function redoEditor() {
  if (!history.canRedo()) return;
  const snapshot = history.redo(takeEditorSnapshot());
  if (!snapshot) return;
  restoreEditorSnapshot(snapshot);
  editorState.dirty = true;
  resetPendingFormEdit();
  updateHistoryButtons();
  setEditorStatus("やり直しました（Redo）", "warn");
}
function captureFormEditStart(target) {
  if (restoringHistory) return;
  if (
    !target.matches("input,select,textarea") ||
    target.type === "hidden" ||
    target.dataset.noHistory !== undefined
  )
    return;
  if (pendingFormSnapshot && pendingFormTarget !== target) {
    pendingFormSnapshot = takeEditorSnapshot();
    pendingFormRecorded = false;
  } else if (!pendingFormSnapshot) {
    pendingFormSnapshot = takeEditorSnapshot();
    pendingFormRecorded = false;
  }
  pendingFormTarget = target;
}
function recordFormEdit(target) {
  if (restoringHistory) return;
  if (
    !target.matches("input,select,textarea") ||
    target.type === "hidden" ||
    target.dataset.noHistory !== undefined
  )
    return;
  if (!pendingFormSnapshot || pendingFormTarget !== target) {
    pendingFormSnapshot = takeEditorSnapshot();
    pendingFormTarget = target;
    pendingFormRecorded = false;
  }
  if (!pendingFormRecorded) {
    recordUndoSnapshot(pendingFormSnapshot);
    pendingFormRecorded = true;
  }
}

function readTargetFromForm() {
  return {
    lon: Number(document.getElementById("target-lon").value),
    lat: Number(document.getElementById("target-lat").value),
  };
}
function readCircleFromForm() {
  return {
    centerLon: Number(document.getElementById("area-center-lon").value),
    centerLat: Number(document.getElementById("area-center-lat").value),
    radiusKm: Number(document.getElementById("area-radius-km").value),
  };
}
function isFollowTarget() {
  return document.getElementById("area-follow-target").checked;
}
function syncCenterFromTarget() {
  const t = readTargetFromForm();
  if (!Number.isFinite(t.lat) || !Number.isFinite(t.lon)) return;
  document.getElementById("area-center-lat").value = coordNum(t.lat);
  document.getElementById("area-center-lon").value = coordNum(t.lon);
}
function updateRadiusReadOnly() {
  const follow = isFollowTarget();
  document.getElementById("area-center-lat").readOnly = follow;
  document.getElementById("area-center-lon").readOnly = follow;
  if (follow) syncCenterFromTarget();
}
function areaType() {
  return document.getElementById("area-type").value;
}
function setAreaType(type) {
  document.getElementById("area-type").value = type;
  updateAreaVisibility();
}

function projectPoint(lon, lat) {
  const { centerLon, centerLat, scale } = mapState.view;
  const cos = Math.cos((centerLat * Math.PI) / 180);
  return [
    mapState.width / 2 + (lon - centerLon) * cos * scale,
    mapState.height / 2 - (lat - centerLat) * scale,
  ];
}
function unprojectPoint(x, y) {
  const { centerLon, centerLat, scale } = mapState.view;
  const cos = Math.max(0.05, Math.cos((centerLat * Math.PI) / 180));
  return [
    centerLon + (x - mapState.width / 2) / (cos * scale),
    centerLat - (y - mapState.height / 2) / scale,
  ];
}

function updatePolygonInfo() {
  const el = document.getElementById("polygon-info");
  if (!el) return;
  if (!mapState.polygons.length) {
    el.textContent = "ポリゴンはありません。「ポリゴンを描く」で地図上に描けます。";
    return;
  }
  const vertexCount = mapState.polygons.reduce(
    (sum, poly) => sum + poly.reduce((s, ring) => s + ring.length, 0),
    0
  );
  el.textContent = `${mapState.polygons.length} ポリゴン / ${vertexCount} 頂点（地図上で頂点をドラッグ編集できます）`;
}
function writePolygonsToTextarea() {
  mapState.polygons = mapState.polygons.filter((poly) => poly.length && poly[0].length >= 3);
  const geo = polygonsToGeoJson(mapState.polygons);
  document.getElementById("area-geojson").value = geo ? JSON.stringify(geo, null, 2) : "";
  updatePolygonInfo();
  markDirty();
  requestMapDraw();
}
function loadPolygonsFromTextarea() {
  const text = document.getElementById("area-geojson").value.trim();
  if (!text) {
    mapState.polygons = [];
    updatePolygonInfo();
    requestMapDraw();
    return true;
  }
  try {
    mapState.polygons = polygonsFromGeoJson(JSON.parse(text));
    updatePolygonInfo();
    requestMapDraw();
    return true;
  } catch (e) {
    setEditorStatus("GeoJSONの読込に失敗しました: " + e.message, "err");
    return false;
  }
}
function normalizeAreaForEditor(rawArea) {
  if (!rawArea || typeof rawArea !== "object") return null;
  if (rawArea.path) return { type: "path", path: rawArea.path };
  if (rawArea.type === "radius" || "radius_km" in rawArea) {
    return { type: "radius", ...rawArea };
  }
  try {
    const polygons = polygonsFromGeoJson(rawArea);
    const geo = polygonsToGeoJson(polygons);
    if (geo) return geo;
  } catch (e) {
    // fall through to radius fallback
  }
  return null;
}

function updateAreaVisibility() {
  const type = areaType();
  document.querySelectorAll("[data-area]").forEach((el) => {
    el.style.display = el.dataset.area === type ? "" : "none";
  });
  if (type === "radius") {
    updateRadiusReadOnly();
  } else if (type === "polygon") {
    updatePolygonInfo();
  } else if (type === "path") {
    previewPathOnMap();
  }
  requestMapDraw();
}

async function previewPathOnMap() {
  const pathInfo = document.getElementById("path-info");
  const value = document.getElementById("area-path").value.trim();
  mapState.pathPolygons = [];
  if (!value) {
    pathInfo.textContent = "";
    requestMapDraw();
    return;
  }
  pathInfo.textContent = "GeoJSONを読み込み中…";
  try {
    const res = await fetch("/json-edit/api/geojson?path=" + encodeURIComponent(value), {
      cache: "no-store",
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
    mapState.pathPolygons = polygonsFromGeoJson(data.data);
    const points = mapState.pathPolygons.flat(2);
    const infoText = `${mapState.pathPolygons.length} ポリゴン / ${points.length} 頂点（地図は参考表示）`;
    pathInfo.textContent = infoText;
    requestMapDraw();
  } catch (e) {
    pathInfo.textContent = "読込失敗: " + e.message;
    requestMapDraw();
  }
}

function readCompetitorRows() {
  return [...document.querySelectorAll("#competitor-rows .competitor-row")].map((row) => {
    const get = (field) => row.querySelector(`[data-field="${field}"]`).value.trim();
    const optionalNumber = (field) => {
      const text = get(field);
      return text === "" ? NaN : Number(text);
    };
    return {
      row,
      id: get("id"),
      name: get("name"),
      lat: optionalNumber("lat"),
      lon: optionalNumber("lon"),
      attractiveness: Number(get("attractiveness") || 1),
      source: row.dataset.source || "",
    };
  });
}
function addCompetitorRow(competitor = {}) {
  const container = document.getElementById("competitor-rows");
  const index = container.children.length + 1;
  const row = document.createElement("div");
  row.className = "competitor-row";
  row.dataset.source = competitor.source || "";
  row.innerHTML = `
    <input data-field="name" placeholder="店舗名" value="${esc(competitor.name || `競合店${index}`)}" />
    <input data-field="lat" type="number" step="0.000001" placeholder="緯度" value="${competitor.lat ?? ""}" />
    <input data-field="lon" type="number" step="0.000001" placeholder="経度" value="${competitor.lon ?? ""}" />
    <input data-field="attractiveness" type="number" step="0.1" min="0.01" placeholder="魅力" title="魅力度" value="${competitor.attractiveness ?? 1}" />
    <input data-field="id" type="hidden" value="${esc(competitor.id || `competitor-${index}`)}" />
    <button class="btn-small" type="button" data-remove>削除</button>
  `;
  row.querySelectorAll("input").forEach((input) => {
    input.addEventListener("input", () => {
      markDirty();
      requestMapDraw();
    });
  });
  row.querySelector("[data-remove]").addEventListener("click", () => {
    recordUndoSnapshot();
    row.remove();
    markDirty();
    requestMapDraw();
  });
  container.appendChild(row);
  return row;
}

function addAudienceConditionRow(condition = {}) {
  const container = document.getElementById("audience-conditions");
  const row = document.createElement("div");
  row.className = "condition-row";
  const sex = condition.sex || "all";
  const rate = condition.daily_visit_rate ?? 0.1;
  const ratePercent = typeof rate === "number" ? +(rate * 100).toFixed(4) : rate;
  row.innerHTML =
    `<div class="condition-head"><span class="condition-index">条件</span>` +
    `<button type="button" class="btn-small" data-remove>削除</button></div>` +
    `<div class="condition-fields">` +
    `<label class="field">年齢下限<input data-field="age_min" type="number" min="0" max="120" step="1" value="${esc(condition.age_min ?? 0)}" /></label>` +
    `<label class="field">年齢上限<input data-field="age_max" type="number" min="0" max="120" step="1" value="${esc(condition.age_max ?? 120)}" /></label>` +
    `<label class="field">性別<select data-field="sex">` +
    `<option value="all"${sex === "all" ? " selected" : ""}>男女合計</option>` +
    `<option value="male"${sex === "male" ? " selected" : ""}>男性</option>` +
    `<option value="female"${sex === "female" ? " selected" : ""}>女性</option>` +
    `</select></label>` +
    `<label class="field">日次来店率 (%)<input data-field="daily_visit_rate" type="number" min="0" max="100" step="0.1" value="${esc(ratePercent)}" /></label>` +
    `</div>`;
  row.querySelectorAll("input,select").forEach((input) => {
    input.addEventListener("input", () => {
      markDirty();
      schedulePopulationUpdate();
    });
    input.addEventListener("change", () => {
      markDirty();
      schedulePopulationUpdate();
    });
  });
  row.querySelector("[data-remove]").addEventListener("click", () => {
    if (container.children.length <= 1) {
      setEditorStatus("対象条件は少なくとも1つ必要です", "warn");
      return;
    }
    recordUndoSnapshot();
    row.remove();
    renumberAudienceConditions();
    markDirty();
    schedulePopulationUpdate();
  });
  container.appendChild(row);
  renumberAudienceConditions();
  return row;
}
function renumberAudienceConditions() {
  document
    .querySelectorAll("#audience-conditions .condition-row .condition-index")
    .forEach((el, index) => {
      el.textContent = `条件 ${index + 1}`;
    });
}
function readAudienceConditionsFromRows() {
  const rows = [...document.querySelectorAll("#audience-conditions .condition-row")];
  if (!rows.length) return { error: "対象条件を1つ以上設定してください" };
  const conditions = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const get = (field) => row.querySelector(`[data-field="${field}"]`).value.trim();
    const ageMin = Number(get("age_min"));
    const ageMax = Number(get("age_max"));
    const ratePercent = Number(get("daily_visit_rate"));
    const rate = ratePercent / 100;
    const error = validateAudienceCondition({
      age_min: ageMin,
      age_max: ageMax,
      sex: get("sex") || "all",
      daily_visit_rate: rate,
    });
    if (error) return { error: `条件 ${i + 1}: ${error}` };
    conditions.push({
      age_min: ageMin,
      age_max: ageMax,
      sex: get("sex") || "all",
      ratePercent,
    });
  }
  return { conditions };
}
function setMapMode(mode) {
  mapState.mode = mode;
  document.querySelectorAll("[data-map-mode]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mapMode === mode);
  });
  if (mode === "draw") {
    if (areaType() !== "polygon") setAreaType("polygon");
    if (!mapState.draftRing) mapState.draftRing = [];
  }
  const canvas = mapState.canvas;
  if (canvas) {
    canvas.classList.toggle(
      "drawing",
      mode === "draw" || mode === "target" || mode === "competitor"
    );
    canvas.style.cursor = mode === "browse" ? "grab" : "crosshair";
  }
  const hints = {
    browse:
      "ドラッグで移動、ホイールでズーム。赤=対象店舗、紫=競合店。ポリゴンは内側ドラッグで移動、辺をダブルクリックで頂点追加、頂点を右クリックで削除できます。",
    target: "地図をクリックして対象店舗の位置を設定します。",
    competitor: "地図をクリックして競合店舗を追加します。",
    draw: "地図をクリックして頂点を追加。最初の点をクリック / 「ポリゴンを閉じる」 / ダブルクリックで確定します。",
  };
  const hint = document.getElementById("map-hint");
  if (hint) hint.textContent = hints[mode] || hints.browse;
  requestMapDraw();
}

function prepareNetwork(fc) {
  const colors = {
    motorway: "#6e7681",
    trunk: "#6e7681",
    primary: "#586069",
    secondary: "#484f58",
    tertiary: "#3d444d",
    residential: "#30363d",
    unclassified: "#30363d",
    living_street: "#30363d",
  };
  const groups = new Map();
  for (const feature of (fc && fc.features) || []) {
    if (!feature.geometry || feature.geometry.type !== "LineString") continue;
    const coords = feature.geometry.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) continue;
    const props = feature.properties || {};
    const color = colors[props.highway] || "#30363d";
    if (!groups.has(color)) groups.set(color, []);
    groups.get(color).push(coords);
  }
  mapState.roadGroups = [...groups.entries()];
  mapState.baseKey = "";
}
async function loadNetworkMap() {
  try {
    const res = await fetch(MAP_API + "/network", { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    mapState.network = await res.json();
    prepareNetwork(mapState.network);
    requestMapDraw();
  } catch (e) {
    log("地図の道路ネットワーク読込失敗: " + e.message, "warn");
  }
}

function circleLonLatRing(centerLat, centerLon, radiusKm, segments = 96) {
  const ring = [];
  for (let i = 0; i < segments; i++) {
    ring.push(circlePoint(centerLat, centerLon, radiusKm, (i / segments) * Math.PI * 2));
  }
  return ring;
}
function pathPolygon(ctx, rings) {
  ctx.beginPath();
  for (const ring of rings) {
    if (!ring.length) continue;
    ring.forEach(([lon, lat], i) => {
      const [x, y] = projectPoint(lon, lat);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
  }
}
function drawPolygonRings(ctx, rings, opts = {}) {
  if (!rings || !rings.length) return;
  pathPolygon(ctx, rings);
  ctx.fillStyle = opts.fill || "rgba(47,129,247,0.18)";
  ctx.fill("evenodd");
  ctx.strokeStyle = opts.stroke || "#2f81f7";
  ctx.lineWidth = opts.lineWidth || 2;
  if (opts.dash) ctx.setLineDash(opts.dash);
  ctx.stroke();
  ctx.setLineDash([]);
  if (opts.vertices) {
    for (const ring of rings) {
      for (const [lon, lat] of ring) {
        const [x, y] = projectPoint(lon, lat);
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fillStyle = "#0d1117";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = opts.vertexColor || "#58a6ff";
        ctx.stroke();
      }
    }
  }
}
function drawMarker(ctx, lon, lat, color, label) {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
  const [x, y] = projectPoint(lon, lat);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  if (x < -50 || y < -50 || x > mapState.width + 50 || y > mapState.height + 50) return;
  ctx.beginPath();
  ctx.arc(x, y, 8, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#0d1117";
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, 2.5, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.fill();
  if (label) {
    ctx.font = "12px ui-sans-serif, system-ui, sans-serif";
    const text = label.length > 26 ? label.slice(0, 25) + "…" : label;
    const width = ctx.measureText(text).width;
    const lx = x + 12;
    const ly = y - 20;
    ctx.fillStyle = "rgba(13,17,23,0.86)";
    ctx.fillRect(lx - 4, ly - 2, width + 8, 18);
    ctx.fillStyle = "#e6edf3";
    ctx.fillText(text, lx, ly + 11);
  }
}

function renderRoadBase() {
  const canvas = mapState.canvas;
  if (!canvas || !mapState.width || !mapState.height) return;
  const key = `${mapState.width}|${mapState.height}|${mapState.dpr}|${mapState.view.centerLon}|${mapState.view.centerLat}|${mapState.view.scale}`;
  if (mapState.baseCanvas && mapState.baseKey === key) return;
  if (!mapState.baseCanvas) mapState.baseCanvas = document.createElement("canvas");
  const base = mapState.baseCanvas;
  base.width = Math.round(mapState.width * mapState.dpr);
  base.height = Math.round(mapState.height * mapState.dpr);
  const bctx = base.getContext("2d");
  bctx.setTransform(mapState.dpr, 0, 0, mapState.dpr, 0, 0);
  bctx.fillStyle = "#0b0f14";
  bctx.fillRect(0, 0, mapState.width, mapState.height);
  bctx.lineWidth = 1;
  for (const [color, lines] of mapState.roadGroups) {
    bctx.beginPath();
    for (const line of lines) {
      line.forEach((point, i) => {
        const [x, y] = projectPoint(point[0], point[1]);
        if (i === 0) bctx.moveTo(x, y);
        else bctx.lineTo(x, y);
      });
    }
    bctx.strokeStyle = color;
    bctx.stroke();
  }
  mapState.baseKey = key;
}

function drawMapNow() {
  const canvas = mapState.canvas;
  if (!canvas || !mapState.ctx || !mapState.width || !mapState.height) return;
  const ctx = mapState.ctx;
  ctx.setTransform(mapState.dpr, 0, 0, mapState.dpr, 0, 0);
  ctx.clearRect(0, 0, mapState.width, mapState.height);
  renderRoadBase();
  if (mapState.baseCanvas) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(mapState.baseCanvas, 0, 0);
    ctx.setTransform(mapState.dpr, 0, 0, mapState.dpr, 0, 0);
  } else {
    ctx.fillStyle = "#0b0f14";
    ctx.fillRect(0, 0, mapState.width, mapState.height);
  }

  const type = areaType();
  if (type === "radius") {
    const c = readCircleFromForm();
    if (
      Number.isFinite(c.centerLat) &&
      Number.isFinite(c.centerLon) &&
      Number.isFinite(c.radiusKm) &&
      c.radiusKm > 0
    ) {
      const ring = circleLonLatRing(c.centerLat, c.centerLon, c.radiusKm);
      drawPolygonRings(ctx, [[ring]], {
        fill: "rgba(47,129,247,0.16)",
        stroke: "#2f81f7",
        lineWidth: 2,
      });
      if (!isFollowTarget()) {
        const [cx, cy] = projectPoint(c.centerLon, c.centerLat);
        ctx.beginPath();
        ctx.arc(cx, cy, 5, 0, Math.PI * 2);
        ctx.fillStyle = "#2f81f7";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#0d1117";
        ctx.stroke();
      }
      const handleLon =
        c.centerLon +
        c.radiusKm / (111.32 * Math.max(0.1, Math.cos((c.centerLat * Math.PI) / 180)));
      const [hx, hy] = projectPoint(handleLon, c.centerLat);
      ctx.beginPath();
      ctx.arc(hx, hy, 6, 0, Math.PI * 2);
      ctx.fillStyle = "#39c5cf";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#0d1117";
      ctx.stroke();
    }
  } else if (type === "polygon") {
    for (const polygon of mapState.polygons) {
      drawPolygonRings(ctx, polygon, {
        fill: "rgba(47,129,247,0.16)",
        stroke: "#2f81f7",
        lineWidth: 2,
        vertices: true,
      });
    }
  } else if (type === "path") {
    for (const polygon of mapState.pathPolygons) {
      drawPolygonRings(ctx, polygon, {
        fill: "rgba(57,197,207,0.10)",
        stroke: "#39c5cf",
        lineWidth: 2,
        dash: [6, 4],
      });
    }
  }

  if (mapState.draftRing && mapState.draftRing.length) {
    const pts = mapState.draftRing.map(([lon, lat]) => projectPoint(lon, lat));
    ctx.beginPath();
    pts.forEach(([x, y], i) => {
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    if (mapState.mouse && mapState.mode === "draw") {
      const [mx, my] = projectPoint(mapState.mouse[0], mapState.mouse[1]);
      ctx.lineTo(mx, my);
    }
    ctx.strokeStyle = "#58a6ff";
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
    for (const [x, y] of pts) {
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fillStyle = pts.length && x === pts[0][0] && y === pts[0][1] ? "#2f81f7" : "#0d1117";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#58a6ff";
      ctx.stroke();
    }
  }

  const target = readTargetFromForm();
  const targetName = document.getElementById("target-name").value.trim() || "対象店舗";
  drawMarker(ctx, target.lon, target.lat, "#f85149", `対象: ${targetName}`);
  for (const competitor of readCompetitorRows()) {
    if (!Number.isFinite(competitor.lat) || !Number.isFinite(competitor.lon)) continue;
    drawMarker(ctx, competitor.lon, competitor.lat, "#a371f7", competitor.name || "競合店");
  }
}
let populationTimer = null;
let populationSeq = 0;
let populationLastKey = "";
let populationAbortController = null;
let populationRetryTimer = null;
let populationRetryCount = 0;
const populationWindows = new Map();
const populationResults = new Map();
const populationMinimized = new Set();
let populationDescriptors = [];
let populationDetailMode = false;

function clampPopulationWindow(el) {
  const wrap = document.querySelector(".map-wrap");
  if (!wrap || !el) return;
  const rect = wrap.getBoundingClientRect();
  const width = el.offsetWidth || 244;
  const height = el.offsetHeight || 138;
  const left = Math.max(4, Math.min(rect.width - width - 4, parseFloat(el.style.left) || 0));
  const top = Math.max(4, Math.min(rect.height - height - 4, parseFloat(el.style.top) || 0));
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
}

function renderPopulationDetails(el, result) {
  const details = el.querySelector(".population-window-details");
  if (!details) return;
  const breakdown = (result && result.breakdown) || [];
  if (!result || result.loading) {
    details.innerHTML = `<div>条件ごとの人数: 計算中…</div>`;
    return;
  }
  if (result.error) {
    details.innerHTML = `<div>条件ごとの人数: 計算失敗</div>`;
    return;
  }
  if (!breakdown.length) {
    details.innerHTML = `<div>条件ごとの人数: データなし</div>`;
    return;
  }
  const sexLabels = { all: "男女合計", male: "男性", female: "女性" };
  details.innerHTML =
    `<div style="margin-bottom:3px">条件ごとの人数（OR・重複含む）</div>` +
    breakdown
      .map((entry, index) => {
        const rate = ((entry.daily_visit_rate ?? 1) * 100).toFixed(1);
        const eligible = Math.round(entry.eligiblePopulation ?? 0).toLocaleString();
        const daily = Math.round(entry.estimatedDailyVisitors ?? 0).toLocaleString();
        const target = Math.round(entry.estimatedTargetDailyVisitors ?? 0).toLocaleString();
        return (
          `<div class="population-condition-row">` +
          `<span class="population-condition-name">条件${index + 1}: ` +
          `${entry.age_min}–${entry.age_max}歳 ${sexLabels[entry.sex] || entry.sex} 来店率${rate}%</span> ` +
          `→ <span class="population-condition-count">${eligible}人</span>` +
          `（日次 ${daily}人 / 対象 ${target}人）</div>`
        );
      })
      .join("");
}

function currentPopulationDescriptors() {
  const num = (id) => Number(document.getElementById(id).value);
  const audienceResult = readAudienceConditionsFromRows();
  if (audienceResult.error) {
    return { invalid: true, reason: audienceResult.error, items: [] };
  }
  const audience = audienceResult.conditions.map((condition) => ({
    age_min: condition.age_min,
    age_max: condition.age_max,
    sex: condition.sex,
    daily_visit_rate: condition.ratePercent / 100,
  }));
  const target = { lat: num("target-lat"), lon: num("target-lon") };
  const type = areaType();
  const items = [];
  if (type === "radius") {
    const tradeArea = {
      type: "radius",
      center_lat: num("area-center-lat"),
      center_lon: num("area-center-lon"),
      radius_km: num("area-radius-km"),
    };
    if (
      !Number.isFinite(tradeArea.center_lat) ||
      !Number.isFinite(tradeArea.center_lon) ||
      !Number.isFinite(tradeArea.radius_km) ||
      tradeArea.radius_km <= 0
    ) {
      return { invalid: true, reason: "商圏の中心・半径を確認してください", items: [] };
    }
    items.push({ key: "radius:0", label: "円（商圏）", tradeArea });
  } else if (type === "polygon") {
    mapState.polygons.forEach((polygon, index) => {
      const tradeArea = polygonsToGeoJson([polygon]);
      if (!tradeArea) return;
      items.push({
        key: `polygon:${index}`,
        label: `ポリゴン ${index + 1}`,
        tradeArea,
      });
    });
    if (!items.length) {
      return { invalid: true, reason: "ポリゴンを描いてください", items: [] };
    }
  } else if (type === "path") {
    if (mapState.pathPolygons.length) {
      mapState.pathPolygons.forEach((polygon, index) => {
        const tradeArea = polygonsToGeoJson([polygon]);
        if (!tradeArea) return;
        items.push({
          key: `path:${index}`,
          label: `ポリゴン ${index + 1}（GeoJSON）`,
          tradeArea,
        });
      });
    } else {
      const pathValue = document.getElementById("area-path").value.trim();
      if (pathValue) {
        items.push({
          key: "path:all",
          label: "GeoJSON商圏",
          tradeArea: { path: pathValue },
        });
      }
    }
    if (!items.length) {
      return { invalid: true, reason: "GeoJSONファイルのパスを入力してください", items: [] };
    }
  } else {
    return { invalid: true, reason: "商圏を設定してください", items: [] };
  }
  if (!items.length) {
    return { invalid: true, reason: "ポリゴンを描いてください", items: [] };
  }
  const targetAttractiveness = num("target-attractiveness");
  if (
    !Number.isFinite(target.lat) ||
    !Number.isFinite(target.lon) ||
    !Number.isFinite(targetAttractiveness) ||
    targetAttractiveness <= 0
  ) {
    return {
      invalid: true,
      reason: "対象店舗の座標・魅力度を確認してください",
      items: [],
    };
  }
  const competitors = [];
  for (const competitor of readCompetitorRows()) {
    const latText = competitor.row.querySelector('[data-field="lat"]').value.trim();
    const lonText = competitor.row.querySelector('[data-field="lon"]').value.trim();
    if (!latText && !lonText) continue;
    if (!Number.isFinite(competitor.lat) || !Number.isFinite(competitor.lon)) {
      return {
        invalid: true,
        reason: `競合店「${competitor.name || "名称未設定"}」の緯度・経度を確認してください`,
        items: [],
      };
    }
    if (!Number.isFinite(competitor.attractiveness) || competitor.attractiveness <= 0) {
      return {
        invalid: true,
        reason: `競合店「${competitor.name || "名称未設定"}」の魅力度は0より大きくしてください`,
        items: [],
      };
    }
    competitors.push({
      id: competitor.id || `competitor-${competitors.length + 1}`,
      name: competitor.name || `競合店${competitors.length + 1}`,
      lat: competitor.lat,
      lon: competitor.lon,
      attractiveness: competitor.attractiveness,
    });
  }
  const beta = num("huff-beta");
  if (!Number.isFinite(beta) || beta < 0) {
    return { invalid: true, reason: "Huff beta は0以上にしてください", items: [] };
  }
  const detourGamma = num("huff-detour-gamma");
  if (!Number.isFinite(detourGamma) || detourGamma < 0) {
    return { invalid: true, reason: "寄り道係数 gamma は0以上にしてください", items: [] };
  }
  const storeSettings = {
    target_store: {
      id: fieldValue("target-id").trim() || "target",
      name: fieldValue("target-name").trim() || "対象店舗",
      lat: target.lat,
      lon: target.lon,
      attractiveness: targetAttractiveness,
    },
    competitors,
    huff: { decay_beta_per_km: beta, detour_gamma_per_min: detourGamma },
  };
  return {
    invalid: false,
    audience,
    items,
    storeSettings,
    huffKey: {
      target: [target.lat, target.lon, targetAttractiveness],
      competitors: competitors.map((c) => [c.lat, c.lon, c.attractiveness]),
      beta,
    },
  };
}

function schedulePopulationUpdate() {
  if (populationTimer) clearTimeout(populationTimer);
  populationTimer = setTimeout(() => {
    populationTimer = null;
    void updatePopulationDisplay();
  }, 250);
}

function initialPopulationWindowPosition(item) {
  let px = null;
  let py = null;
  const coords =
    item.tradeArea && item.tradeArea.type === "Polygon" ? item.tradeArea.coordinates[0] : null;
  if (coords && coords.length > 1) {
    const pts = coords.slice(0, coords.length - 1);
    const lon = pts.reduce((sum, p) => sum + p[0], 0) / pts.length;
    const lat = pts.reduce((sum, p) => sum + p[1], 0) / pts.length;
    const [sx, sy] = projectPoint(lon, lat);
    px = sx + 14;
    py = sy - 20;
  }
  const index = Math.max(
    0,
    populationDescriptors.findIndex((entry) => entry.key === item.key)
  );
  const width = mapState.width || 600;
  const height = mapState.height || 400;
  const winW = 244;
  const winH = 138;
  let x = px == null ? width - winW - 10 - (index % 3) * 12 : px + (index % 3) * 14;
  let y = py == null ? 10 + index * 76 : py + index * 12;
  x = Math.max(6, Math.min(width - winW - 6, x));
  y = Math.max(6, Math.min(height - winH - 6, y));
  return { x, y };
}

function createPopulationWindow(item) {
  const el = document.createElement("div");
  el.className = "population-window";
  el.dataset.key = item.key;
  const pos = initialPopulationWindowPosition(item);
  el.style.left = `${pos.x}px`;
  el.style.top = `${pos.y}px`;
  el.innerHTML =
    `<div class="population-window-head">` +
    `<span class="population-window-title">${esc(item.label)}</span>` +
    `<span class="population-window-min-value"></span>` +
    `<button type="button" class="population-window-toggle" aria-label="最小化" title="最小化">−</button>` +
    `</div>` +
    `<div class="population-window-value">…</div>` +
    `<div class="population-window-sub">計算中…</div>` +
    `<div class="population-window-target">対象店舗 来店換算 …</div>` +
    `<div class="population-window-details"></div>`;
  el.querySelector(".population-window-toggle").addEventListener("click", (event) => {
    event.stopPropagation();
    if (populationMinimized.has(item.key)) populationMinimized.delete(item.key);
    else populationMinimized.add(item.key);
    syncPopulationWindows(populationDescriptors);
    requestAnimationFrame(() => {
      const current = populationWindows.get(item.key);
      if (current) clampPopulationWindow(current);
    });
  });
  const head = el.querySelector(".population-window-head");
  head.addEventListener("pointerdown", (event) => {
    if (event.target.closest(".population-window-toggle")) return;
    event.preventDefault();
    event.stopPropagation();
    const wrap = document.querySelector(".map-wrap");
    const rect = wrap.getBoundingClientRect();
    const startX = event.clientX;
    const startY = event.clientY;
    const origX = parseFloat(el.style.left) || 0;
    const origY = parseFloat(el.style.top) || 0;
    const move = (moveEvent) => {
      const width = el.offsetWidth || 244;
      const height = el.offsetHeight || 138;
      const x = Math.max(4, Math.min(rect.width - width - 4, origX + moveEvent.clientX - startX));
      const y = Math.max(4, Math.min(rect.height - height - 4, origY + moveEvent.clientY - startY));
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  });
  return el;
}

function updatePopulationTotal() {
  const el = document.getElementById("map-population-total");
  if (!el) return;
  if (!populationDescriptors.length) {
    el.textContent = "合計: —";
    return;
  }
  let eligible = 0;
  let dailyVisitors = 0;
  let targetVisitors = 0;
  let population = 0;
  let loading = false;
  let failed = false;
  for (const item of populationDescriptors) {
    const result = populationResults.get(item.key);
    if (!result || result.loading) {
      loading = true;
      continue;
    }
    if (result.error) {
      failed = true;
      continue;
    }
    eligible += result.eligible;
    dailyVisitors += result.dailyVisitors;
    targetVisitors += result.targetVisitors;
    population += result.population;
  }
  if (loading) {
    el.textContent = "合計: 計算中…";
  } else if (failed) {
    el.textContent = "合計: —";
  } else {
    const share = population > 0 ? (eligible / population) * 100 : 0;
    el.textContent =
      `合計: ${eligible.toLocaleString()} 人（日次来店換算 ${dailyVisitors.toLocaleString()} 人 / ` +
      `対象店舗 ${targetVisitors.toLocaleString()} 人） / ` +
      `総人口 ${population.toLocaleString()} 人（${share.toFixed(1)}%）`;
  }
}

function syncPopulationWindows(descriptors) {
  const container = document.getElementById("map-population-windows");
  if (!container) return;
  const wanted = new Set(descriptors.map((item) => item.key));
  for (const [key, el] of [...populationWindows]) {
    if (!wanted.has(key)) {
      el.remove();
      populationWindows.delete(key);
    }
  }
  for (const item of descriptors) {
    let el = populationWindows.get(item.key);
    if (!el) {
      el = createPopulationWindow(item);
      populationWindows.set(item.key, el);
      container.appendChild(el);
    }
    const minimized = populationMinimized.has(item.key);
    el.querySelector(".population-window-title").textContent = item.label;
    el.classList.toggle("minimized", minimized);
    el.classList.toggle("detail", populationDetailMode && !minimized);
    const toggle = el.querySelector(".population-window-toggle");
    toggle.textContent = minimized ? "＋" : "−";
    toggle.title = minimized ? "元に戻す" : "最小化";
    toggle.setAttribute("aria-label", toggle.title);
    const valueEl = el.querySelector(".population-window-value");
    const subEl = el.querySelector(".population-window-sub");
    const targetEl = el.querySelector(".population-window-target");
    const minValueEl = el.querySelector(".population-window-min-value");
    const result = populationResults.get(item.key);
    if (!result || result.loading) {
      valueEl.textContent = "…";
      subEl.textContent = "計算中…";
      targetEl.textContent = "対象店舗 来店換算 …";
      minValueEl.textContent = "…";
    } else if (result.error) {
      valueEl.textContent = "—";
      subEl.textContent = "計算失敗: " + result.error;
      targetEl.textContent = "対象店舗 来店換算 —";
      minValueEl.textContent = "—";
    } else {
      const huff = result.huff || {};
      valueEl.textContent = `${result.eligible.toLocaleString()} 人`;
      minValueEl.textContent = `${result.eligible.toLocaleString()}人 / 対象 ${result.targetVisitors.toLocaleString()}人`;
      subEl.textContent =
        `総人口 ${result.population.toLocaleString()} 人` +
        `（${(result.share * 100).toFixed(1)}%）・${result.meshes}メッシュ / ` +
        `日次来店換算 ${result.dailyVisitors.toLocaleString()} 人`;
      targetEl.innerHTML =
        `対象店舗 来店換算 <strong>${result.targetVisitors.toLocaleString()} 人/日</strong>` +
        `<div class="population-window-target-sub">` +
        `Huff平均シェア ${(result.targetShare * 100).toFixed(1)}%` +
        `（β ${huff.decay_beta_per_km ?? 0}/km・競合 ${huff.competitorCount ?? 0} 店）` +
        `</div>`;
    }
    renderPopulationDetails(el, result);
    clampPopulationWindow(el);
  }
}

async function updatePopulationDisplay(force = false) {
  const population = currentPopulationDescriptors();
  if (population.invalid) {
    populationSeq += 1;
    populationAbortController?.abort();
    populationAbortController = null;
    populationRetryCount = 0;
    populationLastKey = "";
    if (populationRetryTimer) {
      clearTimeout(populationRetryTimer);
      populationRetryTimer = null;
    }
    populationDescriptors = [];
    populationResults.clear();
    for (const el of populationWindows.values()) el.remove();
    populationWindows.clear();
    updatePopulationTotal();
    const totalEl = document.getElementById("map-population-total");
    if (totalEl) totalEl.textContent = `合計: —（${population.reason}）`;
    return;
  }
  const key = JSON.stringify([
    population.audience,
    population.huffKey,
    population.items.map((item) => [item.key, item.tradeArea]),
  ]);
  // A redraw (pan/zoom/resize) must not cancel an identical in-flight request.
  if (key === populationLastKey && !force) return;
  if (key !== populationLastKey) populationRetryCount = 0;
  if (populationRetryTimer) {
    clearTimeout(populationRetryTimer);
    populationRetryTimer = null;
  }
  populationAbortController?.abort();
  populationLastKey = key;
  const seq = ++populationSeq;
  const controller = new AbortController();
  populationAbortController = controller;
  const descriptors = population.items;
  const validKeys = new Set(descriptors.map((item) => item.key));
  for (const keyToCheck of [...populationMinimized]) {
    if (!validKeys.has(keyToCheck)) populationMinimized.delete(keyToCheck);
  }
  populationDescriptors = descriptors;
  populationResults.clear();
  for (const item of descriptors) {
    populationResults.set(item.key, { loading: true });
  }
  syncPopulationWindows(descriptors);
  updatePopulationTotal();
  let failed = false;
  await Promise.all(
    descriptors.map(async (item) => {
      try {
        const res = await fetch("/json-edit/api/population", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            trade_area: item.tradeArea,
            audience: population.audience,
            ...population.storeSettings,
          }),
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(65_000)]),
        });
        const data = await res.json();
        if (seq !== populationSeq || controller.signal.aborted) return;
        if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
        populationResults.set(item.key, {
          eligible: Math.round(data.eligiblePopulation),
          dailyVisitors: Math.round(data.estimatedDailyVisitors ?? 0),
          targetVisitors: Math.round(data.estimatedTargetDailyVisitors ?? 0),
          targetShare: data.targetShare ?? 0,
          population: Math.round(data.population),
          share: data.eligibleShare,
          meshes: data.populationMeshes,
          huff: data.huff || {},
          breakdown: Array.isArray(data.conditionBreakdown) ? data.conditionBreakdown : [],
        });
      } catch (error) {
        if (seq !== populationSeq || controller.signal.aborted) return;
        failed = true;
        populationResults.set(item.key, {
          error:
            error?.name === "TimeoutError"
              ? "人口計算が時間内に完了しませんでした"
              : error instanceof Error
                ? error.message
                : String(error),
        });
      }
      if (seq !== populationSeq || controller.signal.aborted) return;
      syncPopulationWindows(populationDescriptors);
      updatePopulationTotal();
    })
  );
  if (seq !== populationSeq || controller.signal.aborted) return;
  populationAbortController = null;
  // Retry the completed batch once; one successful polygon must not reset
  // another polygon's failure budget or cause an endless retry loop.
  if (failed && populationRetryCount < 1) {
    populationRetryCount += 1;
    populationRetryTimer = setTimeout(() => {
      populationRetryTimer = null;
      if (seq === populationSeq) void updatePopulationDisplay(true);
    }, 1000);
  }
}
function requestMapDraw() {
  schedulePopulationUpdate();
  if (mapState.frame) return;
  mapState.frame = requestAnimationFrame(() => {
    mapState.frame = null;
    drawMapNow();
  });
}
function resizeMapCanvas() {
  const canvas = mapState.canvas;
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const dpr = window.devicePixelRatio || 1;
  mapState.width = rect.width;
  mapState.height = rect.height;
  mapState.dpr = dpr;
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  mapState.ctx = canvas.getContext("2d");
  mapState.baseKey = "";
  requestMapDraw();
}
function fitMapToArea() {
  let minLon = Infinity,
    maxLon = -Infinity,
    minLat = Infinity,
    maxLat = -Infinity;
  const include = ([lon, lat]) => {
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
    minLon = Math.min(minLon, lon);
    maxLon = Math.max(maxLon, lon);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  };
  const target = readTargetFromForm();
  include([target.lon, target.lat]);
  const type = areaType();
  if (type === "radius") {
    const c = readCircleFromForm();
    if (Number.isFinite(c.centerLat) && Number.isFinite(c.centerLon) && c.radiusKm > 0) {
      const ring = circleLonLatRing(c.centerLat, c.centerLon, c.radiusKm * 1.15, 48);
      ring.forEach(include);
    }
  } else if (type === "polygon") {
    mapState.polygons.forEach((poly) => poly.forEach((ring) => ring.forEach(include)));
  } else if (type === "path") {
    mapState.pathPolygons.forEach((poly) => poly.forEach((ring) => ring.forEach(include)));
  }
  if (!Number.isFinite(minLon)) return;
  minLon -= 0.02;
  maxLon += 0.02;
  minLat -= 0.02;
  maxLat += 0.02;
  const w = mapState.width || 800;
  const h = mapState.height || 540;
  const midLat = (minLat + maxLat) / 2;
  const cos = Math.max(0.1, Math.cos((midLat * Math.PI) / 180));
  const lonSpan = Math.max(0.005, maxLon - minLon);
  const latSpan = Math.max(0.005, maxLat - minLat);
  const scale = Math.min(w / (lonSpan * cos), h / latSpan) * 0.9;
  mapState.view.scale = Math.max(50, Math.min(2000000, scale));
  mapState.view.centerLon = (minLon + maxLon) / 2;
  mapState.view.centerLat = (minLat + maxLat) / 2;
  mapState.baseKey = "";
  requestMapDraw();
}

function mapHandleList() {
  const handles = [];
  const target = readTargetFromForm();
  if (Number.isFinite(target.lon) && Number.isFinite(target.lat)) {
    handles.push({ kind: "target", lon: target.lon, lat: target.lat });
  }
  readCompetitorRows().forEach((competitor, index) => {
    if (Number.isFinite(competitor.lon) && Number.isFinite(competitor.lat)) {
      handles.push({
        kind: "competitor",
        index,
        lon: competitor.lon,
        lat: competitor.lat,
      });
    }
  });
  if (areaType() === "radius") {
    const c = readCircleFromForm();
    if (Number.isFinite(c.centerLat) && Number.isFinite(c.centerLon)) {
      if (!isFollowTarget()) {
        handles.push({ kind: "circleCenter", lon: c.centerLon, lat: c.centerLat });
      }
      if (c.radiusKm > 0) {
        handles.push({
          kind: "circleRadius",
          lon:
            c.centerLon +
            c.radiusKm / (111.32 * Math.max(0.1, Math.cos((c.centerLat * Math.PI) / 180))),
          lat: c.centerLat,
        });
      }
    }
  } else if (areaType() === "polygon") {
    mapState.polygons.forEach((polygon, pi) => {
      polygon.forEach((ring, ri) => {
        ring.forEach(([lon, lat], vi) => {
          handles.push({ kind: "vertex", pi, ri, vi, lon, lat });
        });
      });
    });
  }
  return handles;
}
function findMapHandleAt(x, y) {
  let best = null;
  let bestDist = 13;
  for (const handle of mapHandleList()) {
    const [hx, hy] = projectPoint(handle.lon, handle.lat);
    const dist = Math.hypot(x - hx, y - hy);
    if (dist <= bestDist) {
      best = handle;
      bestDist = dist;
    }
  }
  return best;
}

function findPolygonIndexAt(lon, lat) {
  for (let i = 0; i < mapState.polygons.length; i++) {
    if (pointInPolygonLonLat(lon, lat, mapState.polygons[i])) return i;
  }
  return -1;
}
function findPolygonEdgeAt(x, y, tolerance = 10) {
  let best = null;
  let bestDist = tolerance;
  mapState.polygons.forEach((polygon, pi) => {
    polygon.forEach((ring, ri) => {
      const n = ring.length;
      for (let i = 0; i < n; i++) {
        const a = ring[i];
        const b = ring[(i + 1) % n];
        const [ax, ay] = projectPoint(a[0], a[1]);
        const [bx, by] = projectPoint(b[0], b[1]);
        const dx = bx - ax,
          dy = by - ay;
        const len2 = dx * dx + dy * dy;
        const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
        const px = ax + t * dx,
          py = ay + t * dy;
        const dist = Math.hypot(x - px, y - py);
        if (dist <= bestDist) {
          bestDist = dist;
          best = {
            pi,
            ri,
            segIndex: i,
            lon: a[0] + (b[0] - a[0]) * t,
            lat: a[1] + (b[1] - a[1]) * t,
          };
        }
      }
    });
  });
  return best;
}

function mapPointFromEvent(event) {
  const rect = mapState.canvas.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  const [lon, lat] = unprojectPoint(x, y);
  return { x, y, lon, lat };
}
function updateTargetFromMap(lon, lat) {
  document.getElementById("target-lon").value = coordNum(lon);
  document.getElementById("target-lat").value = coordNum(lat);
  if (isFollowTarget()) syncCenterFromTarget();
}
function updateCompetitorFromMap(index, lon, lat) {
  const rows = [...document.querySelectorAll("#competitor-rows .competitor-row")];
  const row = rows[index];
  if (!row) return;
  row.querySelector('[data-field="lon"]').value = coordNum(lon);
  row.querySelector('[data-field="lat"]').value = coordNum(lat);
}
function updateCircleCenterFromMap(lon, lat) {
  document.getElementById("area-center-lon").value = coordNum(lon);
  document.getElementById("area-center-lat").value = coordNum(lat);
}
function finishDraftRing() {
  if (!mapState.draftRing || mapState.draftRing.length < 3) {
    setEditorStatus("ポリゴンには3点以上の頂点が必要です", "warn");
    return;
  }
  recordUndoSnapshot();
  mapState.polygons.push([mapState.draftRing.slice()]);
  mapState.draftRing = null;
  setAreaType("polygon");
  writePolygonsToTextarea();
  setEditorStatus(`ポリゴンを追加しました（${mapState.polygons.length}個）`, "ok");
}

function initEditorMap() {
  mapState.canvas = document.getElementById("editor-map");
  resizeMapCanvas();
  if (typeof ResizeObserver !== "undefined") {
    const observer = new ResizeObserver(() => resizeMapCanvas());
    observer.observe(mapState.canvas);
  }
  window.addEventListener("resize", resizeMapCanvas);
  const canvas = mapState.canvas;
  canvas.addEventListener("pointerdown", (event) => {
    if (!mapState.canvas) return;
    const point = mapPointFromEvent(event);
    const mode = mapState.mode;
    if (mode === "browse" && (event.button === 0 || event.button === 1)) {
      const handle = findMapHandleAt(point.x, point.y);
      if (handle) {
        mapState.dragging = {
          ...handle,
          startX: point.x,
          startY: point.y,
          moved: false,
          undoSnapshot: takeEditorSnapshot(),
          undoRecorded: false,
        };
        canvas.setPointerCapture?.(event.pointerId);
        return;
      }
      if (event.button === 0 && areaType() === "polygon") {
        const polygonIndex = findPolygonIndexAt(point.lon, point.lat);
        if (polygonIndex >= 0) {
          mapState.dragging = {
            kind: "polygon",
            polygonIndex,
            startX: point.x,
            startY: point.y,
            startLon: point.lon,
            startLat: point.lat,
            startPolygons: cloneJson(mapState.polygons),
            moved: false,
            undoSnapshot: takeEditorSnapshot(),
            undoRecorded: false,
          };
          canvas.setPointerCapture?.(event.pointerId);
          return;
        }
      }
      mapState.dragging = {
        kind: "pan",
        startX: point.x,
        startY: point.y,
        startCenterLon: mapState.view.centerLon,
        startCenterLat: mapState.view.centerLat,
      };
      canvas.setPointerCapture?.(event.pointerId);
      canvas.style.cursor = "grabbing";
      return;
    }
    if (mode === "draw" && event.button === 2) {
      mapState.dragging = {
        kind: "pan",
        startX: point.x,
        startY: point.y,
        startCenterLon: mapState.view.centerLon,
        startCenterLat: mapState.view.centerLat,
      };
      canvas.setPointerCapture?.(event.pointerId);
      return;
    }
    if (mode === "target" || mode === "competitor" || mode === "draw") {
      mapState.pointerDown = { x: point.x, y: point.y, mode };
    }
  });
  canvas.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    if (mapState.mode !== "browse") return;
    const point = mapPointFromEvent(event);
    const handle = findMapHandleAt(point.x, point.y);
    if (handle && handle.kind === "vertex") {
      const ring = mapState.polygons[handle.pi][handle.ri];
      if (ring.length <= 3) {
        setEditorStatus("ポリゴンは3点未満にできません", "warn");
        return;
      }
      recordUndoSnapshot();
      ring.splice(handle.vi, 1);
      writePolygonsToTextarea();
      setEditorStatus("頂点を削除しました", "ok");
      requestMapDraw();
    }
  });
  window.addEventListener("pointermove", (event) => {
    if (!mapState.canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    ) {
      if (!mapState.dragging) {
        mapState.mouse = null;
        document.getElementById("map-coords").textContent = "-";
      }
      return;
    }
    const point = mapPointFromEvent(event);
    mapState.mouse = [point.lon, point.lat];
    document.getElementById("map-coords").textContent =
      `lat ${point.lat.toFixed(5)}, lon ${point.lon.toFixed(5)}`;
    const drag = mapState.dragging;
    if (!drag) {
      if (mapState.mode === "browse") {
        const handle = findMapHandleAt(point.x, point.y);
        canvas.style.cursor = handle ? "grab" : "grab";
      }
      if (mapState.mode === "draw") requestMapDraw();
      return;
    }
    if (drag.kind === "pan") {
      const dx = point.x - drag.startX;
      const dy = point.y - drag.startY;
      const cos = Math.max(0.05, Math.cos((mapState.view.centerLat * Math.PI) / 180));
      mapState.view.centerLon = drag.startCenterLon - dx / (cos * mapState.view.scale);
      mapState.view.centerLat = drag.startCenterLat + dy / mapState.view.scale;
      mapState.baseKey = "";
      requestMapDraw();
      return;
    }
    if (Math.hypot(point.x - drag.startX, point.y - drag.startY) > 2) drag.moved = true;
    if (!drag.undoRecorded && drag.moved) {
      drag.undoRecorded = true;
      recordUndoSnapshot(drag.undoSnapshot);
    }
    if (drag.kind === "target") {
      updateTargetFromMap(point.lon, point.lat);
    } else if (drag.kind === "competitor") {
      updateCompetitorFromMap(drag.index, point.lon, point.lat);
    } else if (drag.kind === "circleCenter") {
      updateCircleCenterFromMap(point.lon, point.lat);
    } else if (drag.kind === "circleRadius") {
      const c = readCircleFromForm();
      if (Number.isFinite(c.centerLat) && Number.isFinite(c.centerLon)) {
        const dist = haversineKmJs(c.centerLat, c.centerLon, point.lat, point.lon);
        document.getElementById("area-radius-km").value = Math.max(0.1, Number(dist.toFixed(2)));
      }
    } else if (drag.kind === "vertex") {
      mapState.polygons[drag.pi][drag.ri][drag.vi] = [coordNum(point.lon), coordNum(point.lat)];
      writePolygonsToTextarea();
    } else if (drag.kind === "polygon") {
      const dLon = point.lon - drag.startLon;
      const dLat = point.lat - drag.startLat;
      mapState.polygons = drag.startPolygons.map((polygon) =>
        polygon.map((ring) =>
          ring.map(([lon, lat]) => [coordNum(lon + dLon), coordNum(lat + dLat)])
        )
      );
      writePolygonsToTextarea();
    }
    markDirty();
    requestMapDraw();
  });
  window.addEventListener("pointerup", (event) => {
    if (!mapState.canvas) return;
    const rect = canvas.getBoundingClientRect();
    const inside =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    if (mapState.dragging) {
      if (mapState.dragging.kind === "pan") canvas.style.cursor = "grab";
      mapState.dragging = null;
      requestMapDraw();
      return;
    }
    const pending = mapState.pointerDown;
    mapState.pointerDown = null;
    if (!pending || !inside) return;
    const point = mapPointFromEvent(event);
    if (Math.hypot(point.x - pending.x, point.y - pending.y) > 5) return;
    if (pending.mode === "target") {
      recordUndoSnapshot();
      updateTargetFromMap(point.lon, point.lat);
      markDirty();
      setMapMode("browse");
      setEditorStatus("対象店舗の位置を地図から設定しました", "ok");
      return;
    }
    if (pending.mode === "competitor") {
      recordUndoSnapshot();
      const rows = document.querySelectorAll("#competitor-rows .competitor-row");
      const row = addCompetitorRow({
        id: `competitor-${Date.now()}`,
        name: `競合店${rows.length + 1}`,
        lat: coordNum(point.lat),
        lon: coordNum(point.lon),
        attractiveness: 1,
      });
      markDirty();
      row.scrollIntoView({ block: "nearest" });
      setMapMode("browse");
      setEditorStatus("競合店舗を地図に追加しました", "ok");
      return;
    }
    if (pending.mode === "draw") {
      if (!mapState.draftRing) mapState.draftRing = [];
      const draft = mapState.draftRing;
      if (draft.length >= 3) {
        const [fx, fy] = projectPoint(draft[0][0], draft[0][1]);
        if (Math.hypot(point.x - fx, point.y - fy) < 12) {
          finishDraftRing();
          return;
        }
      }
      if (draft.length) {
        const [lx, ly] = projectPoint(draft[draft.length - 1][0], draft[draft.length - 1][1]);
        if (Math.hypot(point.x - lx, point.y - ly) < 5) return;
      }
      recordUndoSnapshot();
      draft.push([coordNum(point.lon), coordNum(point.lat)]);
      markDirty();
      requestMapDraw();
    }
  });
  canvas.addEventListener("pointerleave", () => {
    if (!mapState.dragging) {
      mapState.mouse = null;
      document.getElementById("map-coords").textContent = "-";
    }
  });
  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const point = mapPointFromEvent(event);
      const before = unprojectPoint(point.x, point.y);
      const factor = Math.exp(-event.deltaY * 0.0015);
      mapState.view.scale = Math.max(50, Math.min(2000000, mapState.view.scale * factor));
      const after = unprojectPoint(point.x, point.y);
      mapState.view.centerLon += before[0] - after[0];
      mapState.view.centerLat += before[1] - after[1];
      mapState.baseKey = "";
      requestMapDraw();
    },
    { passive: false }
  );
  canvas.addEventListener("dblclick", (event) => {
    if (mapState.mode === "draw") {
      event.preventDefault();
      finishDraftRing();
      return;
    }
    if (mapState.mode === "browse" && areaType() === "polygon") {
      const point = mapPointFromEvent(event);
      const edge = findPolygonEdgeAt(point.x, point.y);
      if (!edge) return;
      event.preventDefault();
      recordUndoSnapshot();
      const ring = mapState.polygons[edge.pi][edge.ri];
      ring.splice(edge.segIndex + 1, 0, [coordNum(edge.lon), coordNum(edge.lat)]);
      writePolygonsToTextarea();
      setEditorStatus("辺をダブルクリックして頂点を追加しました", "ok");
      requestMapDraw();
    }
  });
  loadNetworkMap();
}

function fillEditor(config) {
  editorState.validatedConfig = config;
  editorState.dirty = false;
  const target = config.target_store || {};
  document.getElementById("target-id").value = target.id || "target";
  document.getElementById("target-name").value = target.name || "";
  document.getElementById("target-lat").value = target.lat ?? "";
  document.getElementById("target-lon").value = target.lon ?? "";
  document.getElementById("target-attractiveness").value = target.attractiveness ?? 1;

  const guessRadius = {
    type: "radius",
    center_lat: target.lat ?? 36.687,
    center_lon: target.lon ?? 137.291,
    radius_km: 5,
  };
  const rawArea = normalizeAreaForEditor(config.trade_area || config.area) || guessRadius;
  let type = "polygon";
  if (rawArea.path) type = "path";
  else if (rawArea.type === "radius" || "radius_km" in rawArea) type = "radius";
  document.getElementById("area-type").value = type;
  if (type === "radius") {
    const centerLat = rawArea.center_lat ?? target.lat ?? 36.687;
    const centerLon = rawArea.center_lon ?? target.lon ?? 137.291;
    document.getElementById("area-center-lat").value = centerLat;
    document.getElementById("area-center-lon").value = centerLon;
    document.getElementById("area-radius-km").value = rawArea.radius_km ?? 5;
    const sameAsTarget =
      Math.abs(centerLat - (target.lat ?? NaN)) < 1e-7 &&
      Math.abs(centerLon - (target.lon ?? NaN)) < 1e-7;
    document.getElementById("area-follow-target").checked = sameAsTarget;
    updateRadiusReadOnly();
    mapState.polygons = [];
    document.getElementById("area-geojson").value = "";
  } else if (type === "path") {
    document.getElementById("area-path").value = rawArea.path || "";
    mapState.pathPolygons = [];
    previewPathOnMap();
  } else {
    mapState.polygons = polygonsFromGeoJson(rawArea);
    document.getElementById("area-geojson").value = JSON.stringify(
      polygonsToGeoJson(mapState.polygons) || rawArea,
      null,
      2
    );
    updatePolygonInfo();
  }

  const rawAudience = config.audience;
  let conditions = [];
  if (Array.isArray(rawAudience)) conditions = rawAudience;
  else if (rawAudience && Array.isArray(rawAudience.conditions))
    conditions = rawAudience.conditions;
  else if (rawAudience && typeof rawAudience === "object") conditions = [rawAudience];
  if (!conditions.length) {
    conditions = [{ age_min: 0, age_max: 120, sex: "all", daily_visit_rate: 1 }];
  }
  const audienceContainer = document.getElementById("audience-conditions");
  audienceContainer.innerHTML = "";
  conditions.forEach((condition) => addAudienceConditionRow(condition));
  renumberAudienceConditions();
  document.getElementById("car-share").value = +(
    ((config.mode || {}).car_share ?? 1) * 100
  ).toFixed(4);
  document.getElementById("huff-beta").value = (config.huff || {}).decay_beta_per_km ?? 0.5;
  document.getElementById("huff-detour-gamma").value =
    (config.huff || {}).detour_gamma_per_min ?? 0.05;
  document.getElementById("scale").value = config.scale ?? 10;
  document.getElementById("exclude-meshes").value = (config.exclude_origin_meshes || []).join(", ");

  const container = document.getElementById("competitor-rows");
  container.innerHTML = "";
  (config.competitors || []).forEach((competitor) => addCompetitorRow(competitor));
  updateAreaVisibility();
  fitMapToArea();
  requestMapDraw();
  captureEditorDraft();
}
function normalizePresetName(raw) {
  let name = String(raw || "").trim();
  if (name.toLowerCase().endsWith(".json")) name = name.slice(0, -5).trim();
  return name;
}
async function refreshPresetList(selected = editorState.presetName) {
  const select = document.getElementById("config-preset");
  if (!select) return;
  try {
    const res = await fetch("/json-edit/api/configs", { cache: "no-store" });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
    const names = (data.configs || []).map((entry) => entry.name);
    select.innerHTML =
      `<option value="__active__">stores.json（現在の生成設定）</option>` +
      names.map((name) => `<option value="${esc(name)}">${esc(name)}</option>`).join("");
    select.value = names.includes(selected) ? selected : "__active__";
    document.getElementById("preset-delete").disabled = select.value === "__active__";
  } catch (e) {
    log("プリセット一覧の取得に失敗: " + e.message, "warn");
  }
}
async function loadEditorConfig(name = "__active__") {
  setEditorStatus("読み込み中…");
  try {
    let data;
    if (name && name !== "__active__") {
      const res = await fetch(`/json-edit/api/configs/${encodeURIComponent(name)}`, {
        cache: "no-store",
      });
      data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
    } else {
      const res = await fetch("/json-edit/api/config", { cache: "no-store" });
      data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      name = "__active__";
    }
    editorState.presetName = name;
    await refreshPresetList(name);
    document.getElementById("config-preset").value = editorState.presetName;
    document.getElementById("preset-delete").disabled = editorState.presetName === "__active__";
    fillEditor(data.config);
    clearEditorHistory();
    setEditorStatus(
      name === "__active__"
        ? `読み込み完了: ${data.path || "json-edit/stores.json"}`
        : `プリセット読み込み完了: ${name}`,
      "ok"
    );
  } catch (e) {
    setEditorStatus("設定の読込に失敗しました: " + e.message, "err");
  }
}
async function writeActiveConfig(config) {
  const res = await fetch("/json-edit/api/config", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(config),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
}
async function writePresetConfig(name, config) {
  const res = await fetch(`/json-edit/api/configs/${encodeURIComponent(name)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(config),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
}
function requiredNumber(id, label) {
  const value = Number(document.getElementById(id).value);
  if (!Number.isFinite(value)) throw new Error(`${label} に数値を入力してください`);
  return value;
}
function collectEditorConfig() {
  captureEditorDraft();
  const target = {
    id: document.getElementById("target-id").value.trim() || "target",
    name: document.getElementById("target-name").value.trim() || "対象店舗",
    lat: requiredNumber("target-lat", "対象店舗の緯度"),
    lon: requiredNumber("target-lon", "対象店舗の経度"),
    attractiveness: requiredNumber("target-attractiveness", "対象店舗の魅力度"),
  };
  if (target.attractiveness <= 0) throw new Error("対象店舗の魅力度は0より大きくしてください");

  const type = areaType();
  let tradeArea;
  if (type === "radius") {
    tradeArea = {
      type: "radius",
      center_lat: requiredNumber("area-center-lat", "商圏の中心緯度"),
      center_lon: requiredNumber("area-center-lon", "商圏の中心経度"),
      radius_km: requiredNumber("area-radius-km", "商圏の半径"),
    };
    if (tradeArea.radius_km <= 0) throw new Error("商圏の半径は0より大きくしてください");
    if (isFollowTarget()) {
      tradeArea.center_lat = target.lat;
      tradeArea.center_lon = target.lon;
    }
  } else if (type === "path") {
    const pathValue = document.getElementById("area-path").value.trim();
    if (!pathValue) throw new Error("GeoJSONファイルのパスを入力してください");
    tradeArea = { path: pathValue };
  } else {
    const text = document.getElementById("area-geojson").value.trim();
    if (!text) throw new Error("商圏ポリゴンがありません。地図で描くかGeoJSONを入力してください");
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      throw new Error("商圏GeoJSONがJSONとして読めません: " + e.message);
    }
    polygonsFromGeoJson(parsed);
    tradeArea = parsed;
  }

  const audienceResult = readAudienceConditionsFromRows();
  if (audienceResult.error) throw new Error(audienceResult.error);
  const carShare = requiredNumber("car-share", "車来店率");
  if (carShare < 0 || carShare > 100) throw new Error("車来店率は 0〜100% にしてください");
  const audience = audienceResult.conditions.map((condition) => ({
    age_min: condition.age_min,
    age_max: condition.age_max,
    sex: condition.sex,
    daily_visit_rate: condition.ratePercent / 100,
  }));
  const mode = { car_share: carShare / 100 };

  const beta = requiredNumber("huff-beta", "Huff beta");
  if (beta < 0) throw new Error("Huff beta は0以上にしてください");
  const detourGamma = requiredNumber("huff-detour-gamma", "寄り道係数 gamma");
  if (detourGamma < 0) throw new Error("寄り道係数 gamma は0以上にしてください");
  const scale = requiredNumber("scale", "スケール");
  if (scale <= 0) throw new Error("スケールは0より大きくしてください");

  const competitors = readCompetitorRows().map((c, i) => {
    if (!Number.isFinite(c.lat) || !Number.isFinite(c.lon)) {
      throw new Error(`競合店舗 ${i + 1} の緯度・経度に数値を入力してください`);
    }
    if (!Number.isFinite(c.attractiveness) || c.attractiveness <= 0) {
      throw new Error(`競合店舗 ${i + 1} の魅力度は0より大きくしてください`);
    }
    const competitor = {
      id: c.id || `competitor-${i + 1}`,
      name: c.name || `競合店${i + 1}`,
      lat: c.lat,
      lon: c.lon,
      attractiveness: c.attractiveness,
    };
    if (c.source) competitor.source = c.source;
    return competitor;
  });
  const config = {
    ...editorState.validatedConfig,
    scale,
    exclude_origin_meshes: document
      .getElementById("exclude-meshes")
      .value.split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean),
    trade_area: tradeArea,
    audience,
    mode,
    target_store: target,
    competitors,
    huff: {
      ...(editorState.validatedConfig && editorState.validatedConfig.huff
        ? editorState.validatedConfig.huff
        : {}),
      decay_beta_per_km: beta,
      detour_gamma_per_min: detourGamma,
    },
  };
  delete config.area;
  return config;
}
function configForActiveStores(config, fromPreset) {
  if (!fromPreset) return config;
  const tradeArea = config.trade_area;
  if (!tradeArea || typeof tradeArea.path !== "string") return config;
  return {
    ...config,
    trade_area: { ...tradeArea, path: rebasePresetPathForActive(tradeArea.path) },
  };
}
async function saveEditorConfig() {
  const config = collectEditorConfig();
  if (editorState.presetName === "__active__") {
    await writeActiveConfig(config);
  } else {
    await writePresetConfig(editorState.presetName, config);
  }
  editorState.validatedConfig = config;
  editorState.dirty = false;
  return config;
}
async function generateFromEditor() {
  const buttons = [
    "editor-reload",
    "editor-save",
    "editor-generate",
    "add-competitor",
    "preset-load",
    "preset-save-as",
    "preset-delete",
  ];
  buttons.forEach((id) => {
    document.getElementById(id).disabled = true;
  });
  try {
    setEditorStatus(
      editorState.presetName === "__active__"
        ? "設定を保存中…"
        : `プリセット「${editorState.presetName}」を保存中…`
    );
    const config = await saveEditorConfig();
    let activeConfig = config;
    if (editorState.presetName !== "__active__") {
      setEditorStatus("プリセットを stores.json に反映中…");
      activeConfig = configForActiveStores(config, true);
      await writeActiveConfig(activeConfig);
    }
    setEditorStatus("生成中… (json-edit/generate.py)");
    const res = await fetch("/json-edit/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stores: "json-edit/stores.json", config: activeConfig }),
    });
    const data = await res.json().catch(() => ({}));
    const output = (data.output || data.error || "").trim();
    if (output) log("generate.py:\n" + output, data.ok ? "ok" : "err");
    if (!res.ok || !data.ok) {
      throw new Error(
        data.error || `generate.py が失敗しました (exit ${data.exitCode ?? res.status})`
      );
    }
    await loadSummary();
    setEditorStatus(
      editorState.presetName === "__active__"
        ? "生成完了。サマリーとシナリオを更新しました。"
        : `生成完了（プリセット「${editorState.presetName}」を stores.json に反映）。サマリーとシナリオを更新しました。`,
      "ok"
    );
  } catch (e) {
    setEditorStatus("エラー: " + e.message, "err");
    log("設定エディタの生成エラー: " + e.message, "err");
  } finally {
    buttons.forEach((id) => {
      document.getElementById(id).disabled = false;
    });
    document.getElementById("preset-delete").disabled =
      document.getElementById("config-preset").value === "__active__";
  }
}
async function loadSummary() {
  const summary = await fetch("/json-edit/data/summary.json?t=" + Date.now(), {
    cache: "no-store",
  }).then((r) => r.json());
  renderSummary(summary);
  return summary;
}

document.getElementById("btn-load").addEventListener("click", async () => {
  try {
    await loadScenario();
  } catch (e) {
    log("読込失敗: " + e.message, "err");
  }
});
document.getElementById("btn-live").addEventListener("click", () => startLive(3600));
document.getElementById("btn-live-slow").addEventListener("click", () => startLive(1));
document.getElementById("btn-repeat").addEventListener("click", runRepeatable);
document.getElementById("btn-status").addEventListener("click", showStatus);
document.getElementById("btn-result").addEventListener("click", () => showRunResult());

document.getElementById("editor-reload").addEventListener("click", () => {
  void loadEditorConfig(editorState.presetName);
});
document.getElementById("editor-save").addEventListener("click", async () => {
  try {
    await saveEditorConfig();
    const label =
      editorState.presetName === "__active__"
        ? "stores.json"
        : `プリセット「${editorState.presetName}」`;
    setEditorStatus(`${label}に保存しました（生成は未実行）`, "ok");
  } catch (e) {
    setEditorStatus("保存エラー: " + e.message, "err");
  }
});
document.getElementById("editor-generate").addEventListener("click", generateFromEditor);
document.getElementById("config-preset").addEventListener("change", (event) => {
  document.getElementById("preset-delete").disabled = event.target.value === "__active__";
});
document.getElementById("preset-load").addEventListener("click", () => {
  const selected = document.getElementById("config-preset").value;
  if (
    editorState.dirty &&
    !window.confirm("未保存の変更があります。選択した設定を読み込みますか？")
  ) {
    return;
  }
  void loadEditorConfig(selected);
});
document.getElementById("preset-save-as").addEventListener("click", async () => {
  const input = document.getElementById("preset-name");
  const name = normalizePresetName(input.value);
  if (!name) {
    setEditorStatus("新規プリセット名を入力してください", "warn");
    input.focus();
    return;
  }
  try {
    const config = collectEditorConfig();
    const listRes = await fetch("/json-edit/api/configs", { cache: "no-store" });
    const listData = await listRes.json().catch(() => ({}));
    const exists = (listData.configs || []).some((entry) => entry.name === name);
    if (exists && !window.confirm(`プリセット「${name}」は既に存在します。上書きしますか？`)) {
      return;
    }
    await writePresetConfig(name, config);
    editorState.presetName = name;
    editorState.validatedConfig = config;
    editorState.dirty = false;
    input.value = "";
    await refreshPresetList(name);
    document.getElementById("config-preset").value = name;
    document.getElementById("preset-delete").disabled = false;
    setEditorStatus(`プリセット「${name}」に保存しました`, "ok");
  } catch (e) {
    setEditorStatus("プリセット保存エラー: " + e.message, "err");
  }
});
document.getElementById("preset-delete").addEventListener("click", async () => {
  const selected = document.getElementById("config-preset").value;
  if (selected === "__active__") {
    setEditorStatus("stores.json は削除できません", "warn");
    return;
  }
  if (!window.confirm(`プリセット「${selected}」を削除しますか？`)) return;
  try {
    const res = await fetch(`/json-edit/api/configs/${encodeURIComponent(selected)}`, {
      method: "DELETE",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
    if (editorState.presetName === selected) {
      await loadEditorConfig("__active__");
      setEditorStatus(`プリセット「${selected}」を削除しました（stores.json を表示）`, "ok");
    } else {
      await refreshPresetList(document.getElementById("config-preset").value);
      setEditorStatus(`プリセット「${selected}」を削除しました`, "ok");
    }
  } catch (e) {
    setEditorStatus("プリセット削除エラー: " + e.message, "err");
  }
});
document.getElementById("editor-undo").addEventListener("click", undoEditor);
document.getElementById("editor-redo").addEventListener("click", redoEditor);
document.getElementById("add-competitor").addEventListener("click", () => {
  recordUndoSnapshot();
  const container = document.getElementById("competitor-rows");
  const row = addCompetitorRow({ name: `競合店${container.children.length + 1}` });
  markDirty();
  requestMapDraw();
  row.querySelector('[data-field="name"]')?.focus();
});
const editorRoot = document.getElementById("editor");
editorRoot.addEventListener(
  "pointerdown",
  (event) => {
    if (event.target.matches?.("input,select,textarea")) {
      captureFormEditStart(event.target);
    }
  },
  true
);
editorRoot.addEventListener("focusin", (event) => {
  if (event.target.matches?.("input,select,textarea")) {
    captureFormEditStart(event.target);
  }
});
editorRoot.addEventListener("input", (event) => {
  if (
    event.target.matches?.("input,select,textarea") &&
    event.target.dataset.noHistory === undefined
  ) {
    recordFormEdit(event.target);
    syncEditorDraft();
    schedulePopulationUpdate();
  }
});
editorRoot.addEventListener("change", (event) => {
  if (
    event.target.matches?.("input,select,textarea") &&
    event.target.dataset.noHistory === undefined
  ) {
    recordFormEdit(event.target);
    syncEditorDraft();
    schedulePopulationUpdate();
  }
});
window.addEventListener("keydown", (event) => {
  const mod = event.ctrlKey || event.metaKey;
  if (!mod || event.altKey) return;
  const key = event.key.toLowerCase();
  if (key === "z") {
    event.preventDefault();
    if (event.shiftKey) redoEditor();
    else undoEditor();
  } else if (key === "y") {
    event.preventDefault();
    redoEditor();
  }
});

document.getElementById("area-type").addEventListener("change", () => {
  updateAreaVisibility();
  if (areaType() === "polygon") loadPolygonsFromTextarea();
  else if (areaType() === "path") previewPathOnMap();
  markDirty();
  requestMapDraw();
});
document.getElementById("area-follow-target").addEventListener("change", () => {
  updateRadiusReadOnly();
  if (isFollowTarget()) syncCenterFromTarget();
  markDirty();
  requestMapDraw();
});
for (const id of ["target-lat", "target-lon"]) {
  document.getElementById(id).addEventListener("input", () => {
    if (isFollowTarget()) syncCenterFromTarget();
    markDirty();
    requestMapDraw();
  });
}
document.getElementById("target-name").addEventListener("input", () => {
  markDirty();
  requestMapDraw();
});
for (const id of ["area-center-lat", "area-center-lon"]) {
  document.getElementById(id).addEventListener("input", () => {
    if (isFollowTarget()) {
      document.getElementById("area-follow-target").checked = false;
      updateRadiusReadOnly();
    }
    markDirty();
    requestMapDraw();
  });
}
document.getElementById("area-radius-km").addEventListener("input", () => {
  markDirty();
  requestMapDraw();
});
document.getElementById("polygon-start-draw").addEventListener("click", () => {
  setAreaType("polygon");
  if (!mapState.polygons.length) loadPolygonsFromTextarea();
  mapState.draftRing = [];
  setMapMode("draw");
});
document.getElementById("polygon-remove-last").addEventListener("click", () => {
  if (!mapState.polygons.length) return;
  recordUndoSnapshot();
  mapState.polygons.pop();
  writePolygonsToTextarea();
  setEditorStatus("最後のポリゴンを削除しました", "ok");
});
document.getElementById("polygon-clear").addEventListener("click", () => {
  if (!mapState.polygons.length && !mapState.draftRing) return;
  recordUndoSnapshot();
  mapState.polygons = [];
  mapState.draftRing = null;
  writePolygonsToTextarea();
  setEditorStatus("ポリゴンをすべて削除しました", "ok");
});
document.getElementById("apply-geojson").addEventListener("click", () => {
  if (!loadPolygonsFromTextarea()) return;
  setAreaType("polygon");
  markDirty();
  setEditorStatus("GeoJSONを地図に反映しました", "ok");
  requestMapDraw();
});
document.getElementById("load-path-preview").addEventListener("click", () => {
  previewPathOnMap();
  markDirty();
});
document.getElementById("area-path").addEventListener("input", markDirty);
document.getElementById("add-audience-condition").addEventListener("click", () => {
  recordUndoSnapshot();
  const row = addAudienceConditionRow({
    age_min: 20,
    age_max: 59,
    sex: "all",
    daily_visit_rate: 0.1,
  });
  markDirty();
  schedulePopulationUpdate();
  row.querySelector('[data-field="age_min"]')?.focus();
});
for (const id of ["car-share", "huff-beta", "huff-detour-gamma", "scale", "exclude-meshes"]) {
  document.getElementById(id).addEventListener("input", markDirty);
  document.getElementById(id).addEventListener("change", markDirty);
}

document.querySelectorAll("[data-map-mode]").forEach((button) => {
  button.addEventListener("click", () => setMapMode(button.dataset.mapMode));
});
document.getElementById("map-close-ring").addEventListener("click", () => {
  finishDraftRing();
  requestMapDraw();
});
document.getElementById("map-undo").addEventListener("click", () => {
  if (mapState.draftRing && mapState.draftRing.length) {
    recordUndoSnapshot();
    mapState.draftRing.pop();
    markDirty();
  } else if (mapState.polygons.length) {
    recordUndoSnapshot();
    mapState.polygons.pop();
    writePolygonsToTextarea();
  }
  requestMapDraw();
});
document.getElementById("map-fit").addEventListener("click", fitMapToArea);
document.getElementById("map-population-reset").addEventListener("click", () => {
  populationMinimized.clear();
  syncPopulationWindows(populationDescriptors);
  updatePopulationTotal();
});
document.getElementById("map-population-detail").addEventListener("click", (event) => {
  populationDetailMode = !populationDetailMode;
  const button = event.currentTarget;
  button.classList.toggle("active", populationDetailMode);
  button.setAttribute("aria-pressed", String(populationDetailMode));
  syncPopulationWindows(populationDescriptors);
  for (const el of populationWindows.values()) clampPopulationWindow(el);
});

(async () => {
  initEditorMap();
  try {
    const summary = await loadSummary();
    log(
      `summary: ${summary.counts.totalKept} trips (worker ${summary.counts.workerKept} / home ${summary.counts.homeKept}), generated ${summary.generatedAt}`
    );
  } catch (e) {
    log("summary 読込失敗: " + e.message, "err");
  }
  try {
    await loadEditorConfig("__active__");
  } catch (e) {
    setEditorStatus("設定の読込に失敗しました: " + e.message, "err");
  }
  try {
    await checkMap();
  } catch (e) {
    document.getElementById("map-pill").textContent = "active map: 確認失敗";
    log(e.message, "err");
  }
  try {
    await showRunResult();
  } catch (e) {
    log("最新結果の読込失敗: " + e.message, "err");
  }
})();
