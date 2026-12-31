import { cn } from "@/lib/utils";
import { Eyebrow, Tag, mono } from "@/Dock/DockPanelKit";
import { ASSERTION_STATE, VERDICT, explainVerdict, humanize } from "@/lib/scenarioRuns";
import { formatClock } from "@/utils/duration";
import type { ScenarioAssertionResult, ScenarioRunRecord, ScenarioRunResult } from "@/types";
import { useT } from "@/i18n";

const LEVEL_LABEL: Record<string, string> = {
  free: "Free flow",
  slow: "Slow",
  heavy: "Heavy",
  jammed: "Jammed",
};

function AssertionRow({ assertion }: { assertion: ScenarioAssertionResult }) {
  const tx = useT();
  const { label, tone } = ASSERTION_STATE[assertion.state];
  return (
    <li className="grid grid-cols-[1fr_auto] items-start gap-2.5 border-t border-border-soft py-2 first:border-t-0">
      <div className="min-w-0">
        <div className="text-label font-medium text-foreground">{assertion.label}</div>
        <dl
          className={cn(
            mono,
            "mt-1 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 break-words text-meta text-muted-foreground"
          )}
        >
          <dt className="text-muted-foreground first-letter:uppercase">{tx("expected")}</dt>
          <dd className="min-w-0">{assertion.expected}</dd>
          <dt className="text-muted-foreground first-letter:uppercase">
            {assertion.state === "pending" ? tx("so far") : tx("actual")}
          </dt>
          <dd className={cn("min-w-0", assertion.state === "failed" && "text-status-error")}>
            {assertion.actual}
          </dd>
        </dl>
        {assertion.detail && assertion.state !== "passed" && (
          <p className="mt-1 break-words text-meta text-muted-foreground">{assertion.detail}</p>
        )}
      </div>
      <Tag tone={tone}>{label}</Tag>
    </li>
  );
}

/** How a run was graded: the verdict, each assertion, and events that failed. */
export default function RunResult({
  run,
}: {
  run: ScenarioRunResult & { metrics?: ScenarioRunRecord["metrics"] };
}) {
  const tx = useT();
  const verdict = VERDICT[run.verdict];
  const traffic = run.metrics?.traffic;
  const roads = traffic?.roads;
  const lengthByLevel = traffic?.roadLengthByLevelKm;
  const timeline = traffic?.congestionTimeline;
  return (
    <section className="flex flex-col gap-1.5" aria-label={tx("Run result")}>
      <div className="flex items-center justify-between gap-2">
        <Eyebrow>{tx("Result")}</Eyebrow>
        <div role="status">
          <Tag tone={verdict.tone}>{verdict.label}</Tag>
        </div>
      </div>
      <p className="text-meta text-muted-foreground">{explainVerdict(run)}</p>
      {traffic?.congestedLengthKm != null && (
        <div className="mt-1">
          <Eyebrow>{tx("Congested road length")}</Eyebrow>
          <p className="text-meta text-foreground">
            {tx("Congested {value} km (heavy+jammed)", {
              value: traffic.congestedLengthKm.toFixed(2),
            })}
            {traffic.delayedLengthKm != null && (
              <>
                {" · "}
                {tx("Slow or worse {value} km", {
                  value: traffic.delayedLengthKm.toFixed(2),
                })}
              </>
            )}
          </p>
          {timeline && (
            <p className="text-meta text-foreground">
              {timeline.peak
                ? tx("Peak {value} km at {start}–{end} into the run · time average {mean} km", {
                    value: timeline.peak.congestedLengthKm.toFixed(2),
                    start: formatClock(timeline.peak.startSeconds),
                    end: formatClock(timeline.peak.endSeconds),
                    mean: timeline.meanCongestedLengthKm.toFixed(3),
                  })
                : tx("No congestion in any {minutes} min interval", {
                    minutes: timeline.intervalSeconds / 60,
                  })}
            </p>
          )}
          {lengthByLevel && (
            <p className="text-meta text-muted-foreground">
              {tx(
                "Observed road {total} km: free {free}, slow {slow}, heavy {heavy}, jammed {jammed}",
                {
                  total: lengthByLevel.total.toFixed(2),
                  free: lengthByLevel.free.toFixed(2),
                  slow: lengthByLevel.slow.toFixed(2),
                  heavy: lengthByLevel.heavy.toFixed(2),
                  jammed: lengthByLevel.jammed.toFixed(2),
                }
              )}
              {!!lengthByLevel.unrated && (
                <>
                  {" · "}
                  {tx("Under {count} vehicles, not rated {value} km", {
                    count: traffic.minSegmentVehicles ?? "?",
                    value: lengthByLevel.unrated.toFixed(2),
                  })}
                </>
              )}
            </p>
          )}
        </div>
      )}
      {roads && roads.length > 0 && (
        <div className="mt-1">
          <Eyebrow>{tx("Most congested roads")}</Eyebrow>
          <ol className="mt-1 flex flex-col" aria-label={tx("Most congested roads")}>
            {roads.slice(0, 10).map((road, i) => (
              <li
                key={`${road.name ?? road.streetId ?? road.highway}-${i}`}
                className="grid grid-cols-[1.25rem_1fr_auto] items-start gap-2 border-t border-border-soft py-1.5 text-meta first:border-t-0"
              >
                <span className={cn(mono, "text-muted-foreground")}>{i + 1}</span>
                <span className="min-w-0">
                  <span className="block truncate text-foreground">
                    {road.name ?? `${road.highway} (way ${road.streetId ?? "?"})`}
                    <span className="ml-1.5 text-muted-foreground">
                      {tx(LEVEL_LABEL[road.level] ?? road.level)}
                    </span>
                  </span>
                  <span className="text-muted-foreground">
                    {tx("Avg delay {value} s/veh", {
                      value: Math.round(road.meanDelaySeconds).toLocaleString(),
                    })}{" "}
                    ·{" "}
                    {tx("Travel {value} min/km", {
                      value: (road.meanSpeedKph > 0 ? 60 / road.meanSpeedKph : 0).toFixed(1),
                    })}{" "}
                    ·{" "}
                    {tx("Delay distance {value} km/veh", {
                      value: road.meanDelayKm.toFixed(1),
                    })}
                  </span>
                </span>
                <span className={cn(mono, "text-right text-foreground")}>
                  {road.meanSpeedKph.toFixed(1)} km/h
                  <span className="block text-muted-foreground">
                    {Math.round(road.speedRatio * 100)}%
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
      {run.assertions.length > 0 && (
        <ul className="flex flex-col" aria-label={tx("Assertions")}>
          {run.assertions.map((assertion, i) => (
            <AssertionRow key={`${assertion.type}-${i}`} assertion={assertion} />
          ))}
        </ul>
      )}
      {run.routing.lastError && (
        <p className="break-words text-meta text-status-error">
          {tx("Last route search error: {error}", { error: run.routing.lastError })}
        </p>
      )}
      {run.eventErrors.length > 0 && (
        <>
          <Eyebrow className="mt-1 text-status-error">{tx("Events that failed")}</Eyebrow>
          <ul className="flex flex-col gap-1" aria-label={tx("Events that failed")}>
            {run.eventErrors.map((e, i) => (
              <li key={`${e.at}-${i}`} className="flex gap-2 text-meta">
                <span className={cn(mono, "text-muted-foreground")}>{formatClock(e.at)}</span>
                <span className="min-w-0 break-words text-muted-foreground">
                  <span className="text-foreground">{humanize(e.action)}</span> {e.error}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
