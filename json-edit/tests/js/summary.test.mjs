import test from "node:test";
import assert from "node:assert/strict";

// dom.js looks up the log element as it loads.
globalThis.document ??= { getElementById: () => null };
const { runTime, timelineHtml } = await import("../../web/js/summary.js");

const interval = (startSeconds, congestedLengthKm, delayedLengthKm) => ({
  startSeconds,
  endSeconds: startSeconds + 900,
  observedLengthKm: 5,
  ratedLengthKm: 3,
  congestedLengthKm,
  delayedLengthKm,
});

test("runTime shows clock time with a start hour and elapsed time without", () => {
  assert.equal(runTime(36900, 7), "17:15");
  assert.equal(runTime(36900, 7.5), "17:45");
  assert.equal(runTime(36900, null), "10:15");
});

test("timelineHtml shows the peak and only the intervals with slow traffic", () => {
  const peak = interval(36900, 1.25, 2);
  const timeline = {
    intervalSeconds: 900,
    intervals: [interval(0, 0, 0), peak],
    peak,
    meanCongestedLengthKm: 0.625,
  };
  const html = timelineHtml(timeline, 7);
  assert.match(html, /ピーク渋滞延長: 1\.25 km<\/b>（17:15–17:30） \/ 時間平均: 0\.625 km/);
  assert.match(html, /<th>時刻<\/th>/);
  assert.equal(html.match(/<tr><td>/g).length, 1);
  assert.match(timelineHtml(timeline, null), /<th>開始からの時間<\/th>/);
});

test("timelineHtml copes with quiet and older runs", () => {
  assert.equal(timelineHtml(undefined, 7), "");
  assert.match(
    timelineHtml({ intervalSeconds: 900, intervals: [], peak: null, meanCongestedLengthKm: 0 }, 7),
    /15分ごとの集計で渋滞なし/
  );
});
