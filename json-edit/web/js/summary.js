import { esc } from "./dom.js";

const LEVEL_LABELS = { free: "円滑", slow: "やや混雑", heavy: "混雑", jammed: "渋滞" };

/** Name and start hour of the scenario the page describes, to show clock times. */
let described = null;

/** Clock time `seconds` into a run that starts at `startHour`, or the elapsed time without one. */
export function runTime(seconds, startHour) {
  const minutes = Math.round(((startHour ?? 0) * 3600 + seconds) / 60);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

/** Peak, time average and intervals of the congested length; empty for older runs. */
export function timelineHtml(timeline, startHour) {
  if (!timeline) return "";
  const minutes = timeline.intervalSeconds / 60;
  const { peak } = timeline;
  if (!peak) return `<p style="margin-bottom:8px">${minutes}分ごとの集計で渋滞なし</p>`;
  const time = (i) => `${runTime(i.startSeconds, startHour)}–${runTime(i.endSeconds, startHour)}`;
  const rows = timeline.intervals
    .filter((i) => i.delayedLengthKm > 0)
    .map(
      (i) =>
        `<tr><td>${time(i)}</td><td class="num">${i.congestedLengthKm.toFixed(2)}</td>` +
        `<td class="num">${i.delayedLengthKm.toFixed(2)}</td>` +
        `<td class="num">${i.ratedLengthKm.toFixed(2)}</td>` +
        `<td class="num">${i.observedLengthKm.toFixed(2)}</td></tr>`
    )
    .join("");
  return (
    `<p style="margin-bottom:8px"><b>ピーク渋滞延長: ${peak.congestedLengthKm.toFixed(2)} km</b>` +
    `（${time(peak)}） / 時間平均: ${timeline.meanCongestedLengthKm.toFixed(3)} km</p>` +
    `<details style="margin-bottom:8px"><summary>${minutes}分ごとの渋滞延長</summary>` +
    `<table><thead><tr><th>${startHour == null ? "開始からの時間" : "時刻"}</th>` +
    `<th class="num">渋滞延長 km</th><th class="num">やや混雑以上 km</th>` +
    `<th class="num">判定対象 km</th><th class="num">観測 km</th></tr></thead>` +
    `<tbody>${rows}</tbody></table></details>`
  );
}

export function renderRunResult(run) {
  const traffic = run.metrics && run.metrics.traffic;
  const roads = (traffic && traffic.roads) || [];
  const card = document.getElementById("result-card");
  card.style.display = "";
  const vehicles = run.metrics && run.metrics.vehicles;
  const avg = vehicles ? vehicles.avgSpeedKph.toFixed(1) : "-";
  const congestedLength =
    traffic && traffic.congestedLengthKm != null
      ? ` / 渋滞延長=${traffic.congestedLengthKm.toFixed(2)} km`
      : "";
  document.getElementById("result-meta").textContent =
    `${run.scenario.name} / verdict=${run.verdict} / vehicles=${vehicles ? vehicles.count : "-"} / ` +
    `avg=${avg} km/h / vehicleWeight=${(traffic && traffic.vehicleWeight) || 1}${congestedLength}`;
  if (!roads.length) {
    document.getElementById("result-roads").innerHTML =
      "<p>道路別の結果がありません（simpleモデル、または道路別集計を追加する前の実行結果です）。</p>";
    return;
  }
  const rows = roads
    .slice(0, 20)
    .map((road, i) => {
      const travel = road.meanSpeedKph > 0 ? (60 / road.meanSpeedKph).toFixed(2) : "-";
      const free = road.freeFlowKph > 0 ? (60 / road.freeFlowKph).toFixed(2) : "-";
      const meanDelay =
        road.meanDelaySeconds != null
          ? Math.round(road.meanDelaySeconds)
          : road.vehicles > 0
            ? Math.round(road.delaySeconds / road.vehicles)
            : "-";
      const meanDelayKm = road.meanDelayKm != null ? road.meanDelayKm.toFixed(1) : "-";
      const name = road.name
        ? esc(road.name)
        : `${esc(road.highway)} (way ${esc(road.streetId ?? "?")})`;
      return (
        `<tr><td class="num">${i + 1}</td><td>${name}</td>` +
        `<td>${LEVEL_LABELS[road.level] || esc(road.level)}</td>` +
        `<td class="num">${meanDelay} 秒/台</td>` +
        `<td class="num">${travel} 分/km</td>` +
        `<td class="num">${free} 分/km</td>` +
        `<td class="num">${meanDelayKm} km/台</td>` +
        `<td class="num">${road.lengthKm != null ? road.lengthKm.toFixed(2) : "-"}</td>` +
        `<td class="num">${road.congestedLengthKm != null ? road.congestedLengthKm.toFixed(2) : "-"}</td>` +
        `<td class="num">${road.meanSpeedKph.toFixed(1)} / ${road.freeFlowKph.toFixed(1)} km/h</td>` +
        `<td class="num">${Math.round(road.speedRatio * 100)}%</td>` +
        `<td class="num">${Math.round(road.vehicles).toLocaleString()}</td></tr>`
      );
    })
    .join("");
  const byLevel = traffic.roadLengthByLevelKm;
  const lengthSummary =
    traffic.congestedLengthKm != null
      ? `<p style="margin-bottom:8px"><b>渋滞延長（混雑＋渋滞）: ${traffic.congestedLengthKm.toFixed(2)} km</b>` +
        (traffic.delayedLengthKm != null
          ? ` / やや混雑以上: ${traffic.delayedLengthKm.toFixed(2)} km`
          : "") +
        (byLevel
          ? ` / 観測道路延長: ${byLevel.total.toFixed(2)} km` +
            `（円滑 ${byLevel.free.toFixed(2)}・やや混雑 ${byLevel.slow.toFixed(2)}・` +
            `混雑 ${byLevel.heavy.toFixed(2)}・渋滞 ${byLevel.jammed.toFixed(2)}` +
            (byLevel.unrated
              ? `・${esc(traffic.minSegmentVehicles ?? "?")}台未満で判定なし ${byLevel.unrated.toFixed(2)}`
              : "") +
            ` km）`
          : "") +
        `</p>`
      : "";
  const startHour = described && described.name === run.scenario.name ? described.startHour : null;
  document.getElementById("result-roads").innerHTML =
    `${lengthSummary}${timelineHtml(traffic.congestionTimeline, startHour)}` +
    `<table><thead><tr><th class="num">#</th><th>道路</th><th>レベル</th>` +
    `<th class="num">平均遅延</th><th class="num">通過</th><th class="num">自由流</th>` +
    `<th class="num">遅延距離</th><th class="num">延長</th><th class="num">渋滞延長</th>` +
    `<th class="num">速度 平均/自由</th>` +
    `<th class="num">速度比</th><th class="num">車両数</th></tr></thead>` +
    `<tbody>${rows}</tbody></table>` +
    `<p style="margin-top:8px">遅延距離 = 平均遅延時間を自由流速度で走った場合の距離換算。延長 = 観測した道路区間の物理延長（上下線をまとめて1回）、渋滞延長 = そのうち混雑＋渋滞レベルの区間。上位20道路を表示。</p>`;
}

export function renderSummary(s) {
  described = { name: s.name, startHour: s.scenarioStartHour ?? null };
  const c = s.counts;
  const rawAudience = s.audience;
  let audienceConditions = [];
  if (Array.isArray(rawAudience)) audienceConditions = rawAudience;
  else if (rawAudience && Array.isArray(rawAudience.conditions))
    audienceConditions = rawAudience.conditions;
  else if (rawAudience && typeof rawAudience === "object") audienceConditions = [rawAudience];
  if (!audienceConditions.length) {
    audienceConditions = [{ age_min: 0, age_max: 120, sex: "all", daily_visit_rate: 1 }];
  }
  const sexLabels = { all: "男女合計", male: "男性", female: "女性" };
  const audienceText = audienceConditions
    .map(
      (condition) =>
        `${condition.age_min}–${condition.age_max}歳 ${sexLabels[condition.sex] || condition.sex} ` +
        `来店率${((condition.daily_visit_rate ?? 1) * 100).toFixed(1)}%`
    )
    .join(" OR ");
  const tradeArea = s.tradeArea || s.area || { label: "-" };
  const eligiblePopulation = s.eligiblePopulation ?? c.eligiblePopulation ?? c.populationTotal;
  const totalPopulation = s.populationInArea ?? c.populationTotal;
  const eligibleShare =
    s.eligibleShare != null
      ? s.eligibleShare
      : totalPopulation > 0
        ? eligiblePopulation / totalPopulation
        : 0;
  const carShare = s.mode && s.mode.car_share != null ? s.mode.car_share : 1;
  const workerCar = c.workerCarTrips ?? c.workerKept;
  const homeCar = c.homeCarTrips ?? c.homeKept;
  const detour = s.detour;
  const detourText = detour
    ? ` / 寄り道γ=${detour.detourGammaPerMin}/分（平均${detour.averageTargetDetourMinutes}分・${detour.averageTargetDetourKm}km）`
    : "";
  const stats = [
    [
      "就業地→店舗→自宅",
      c.workerKept,
      `潜在 ${c.workerPotential} 件 / 車 ${workerCar} 台 / シェア平均 ${(s.shares.workerAverage * 100).toFixed(1)}%`,
    ],
    [
      "自宅→店舗→自宅",
      c.homeKept,
      `潜在 ${c.homePotential} 件 / 車 ${homeCar} 台 / シェア平均 ${(s.shares.homeAverage * 100).toFixed(1)}%`,
    ],
    [
      "合計トリップ",
      c.totalKept,
      `車 ${c.vehicles} 台（車来店率 ${(carShare * 100).toFixed(0)}%）・${c.events} イベント / スケール 1:${s.scale}`,
    ],
    [
      "商圏内 条件適合人口",
      Number(eligiblePopulation).toLocaleString(),
      `${tradeArea.label} / 総人口 ${Number(totalPopulation).toLocaleString()} 人の ${(eligibleShare * 100).toFixed(1)}% / 日次来店換算 ${Number(s.estimatedDailyVisitors ?? 0).toLocaleString()} 人 / ${audienceText}`,
    ],
    [
      "店舗シェア幅",
      `${(s.shares.min * 100).toFixed(1)}–${(s.shares.max * 100).toFixed(1)}%`,
      `beta=${s.beta}/km / 競合 ${s.competitors.length} 店${detourText}`,
    ],
    [
      "人口 / 従業者",
      `${Number(totalPopulation).toLocaleString()} / ${Number(c.employeeTotal).toLocaleString()}`,
      `${c.populationMeshes} / ${c.employeeMeshes} メッシュ`,
    ],
  ];
  document.getElementById("stats").innerHTML = stats
    .map(
      ([label, value, sub]) =>
        `<div class="stat"><div class="label">${esc(label)}</div><div class="value">${esc(value)}</div><div class="sub">${esc(sub)}</div></div>`
    )
    .join("");

  const rows = [
    `<tr><td><b>${esc(s.targetStore.name)}</b> (対象)</td><td class="num">${s.targetStore.lat.toFixed(5)}, ${s.targetStore.lon.toFixed(5)}</td><td class="num">${esc(s.targetStore.attractiveness)}</td><td class="num">—</td></tr>`,
    ...s.competitors.map(
      (c) =>
        `<tr><td>${esc(c.name)}</td><td class="num">${c.lat.toFixed(5)}, ${c.lon.toFixed(5)}</td><td class="num">${esc(c.attractiveness)}</td><td class="num">${esc(c.distanceKm)} km</td></tr>`
    ),
  ];
  document.getElementById("stores").innerHTML =
    `<table><thead><tr><th>店舗</th><th class="num">緯度, 経度</th><th class="num">魅力度</th><th class="num">対象店舗から</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;
}
