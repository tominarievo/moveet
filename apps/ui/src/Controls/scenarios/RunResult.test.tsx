import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { run } from "@/test/scenarioRuns";
import type { ScenarioRunRecord } from "@/types";
import RunResult from "./RunResult";

type Traffic = NonNullable<ScenarioRunRecord["metrics"]["traffic"]>;

function show(figures: Partial<Traffic>) {
  const record = run("r");
  const traffic: Traffic = {
    model: "realistic",
    stops: 0,
    signalStops: 0,
    signalDelaySeconds: 0,
    maxQueue: 0,
    meanQueued: 0,
    longestQueues: [],
    gridlocksResolved: 0,
    congestedLengthKm: 1,
    ...figures,
  };
  render(
    <RunResult
      run={{
        runId: record.id,
        outcome: record.outcome,
        verdict: record.verdict,
        assertions: record.assertions,
        eventErrors: record.eventErrors,
        routing: record.routing,
        metrics: { ...record.metrics, traffic },
      }}
    />
  );
}

describe("RunResult congestion", () => {
  it("shows the peak with its time, the average, and what was not rated", () => {
    const peak = {
      startSeconds: 36_900,
      endSeconds: 37_800,
      observedLengthKm: 6,
      ratedLengthKm: 4,
      congestedLengthKm: 1.25,
      delayedLengthKm: 2,
    };
    show({
      minSegmentVehicles: 5,
      roadLengthByLevelKm: { total: 6, free: 2, slow: 1, heavy: 1, jammed: 0, unrated: 2 },
      congestionTimeline: {
        intervalSeconds: 900,
        intervals: [peak],
        peak,
        meanCongestedLengthKm: 0.625,
      },
    });
    expect(
      screen.getByText("Peak 1.25 km at 10:15:00–10:30:00 into the run · time average 0.625 km")
    ).toBeInTheDocument();
    expect(screen.getByText(/Under 5 vehicles, not rated 2\.00 km/)).toBeInTheDocument();
  });

  it("says when no interval was congested", () => {
    show({
      congestionTimeline: {
        intervalSeconds: 900,
        intervals: [],
        peak: null,
        meanCongestedLengthKm: 0,
      },
    });
    expect(screen.getByText("No congestion in any 15 min interval")).toBeInTheDocument();
  });

  it("leaves both out for a run from before they were measured", () => {
    show({ roadLengthByLevelKm: { total: 4, free: 2, slow: 1, heavy: 1, jammed: 0 } });
    expect(screen.getByText(/^Congested 1\.00 km/)).toBeInTheDocument();
    expect(screen.queryByText(/into the run|interval|not rated/)).not.toBeInTheDocument();
  });
});
