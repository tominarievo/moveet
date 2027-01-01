import { useEffect, useRef } from "react";
import client from "@/utils/client";
import { toast } from "@/lib/toast";
import { explainVerdict } from "@/lib/scenarioRuns";
import type { ScenarioEventPayload, ScenarioVerdict } from "@/types";
import type { DockNavigation } from "./useDockNavigation";
import { requestRun } from "./runFocus";
import { t } from "@/i18n";

/** Long enough to read the result and reach for the button. */
const DURATION = 12_000;

const ENDED: Record<ScenarioVerdict, { said: string; kind: "success" | "error" | "info" }> = {
  passed: { said: t("{name} passed."), kind: "success" },
  failed: { said: t("{name} failed."), kind: "error" },
  not_graded: { said: t("{name} ended."), kind: "info" },
  pending: { said: t("{name} ended."), kind: "info" },
};

function tempoNote(tempo: ScenarioEventPayload["tempo"]): string {
  if (!tempo) return "";
  if (tempo.during !== tempo.after) return t(" Tempo is back to {after}×.", { after: tempo.after });
  return tempo.after > 1 ? t(" Tempo is still {after}×.", { after: tempo.after }) : "";
}

/**
 * Says that a scenario run ended, wherever in the console the user is, with a
 * way to its result. Mount it once.
 */
export function useScenarioNotices(open: DockNavigation["open"]): void {
  const latest = useRef(open);
  latest.current = open;

  useEffect(() => {
    const see = (runId?: string) =>
      runId
        ? {
            label: t("See result"),
            onClick: () => {
              requestRun(runId);
              latest.current("session", "runs");
            },
          }
        : undefined;

    const offLive = client.onScenarioEvent(({ type, name = t("The scenario"), run, tempo }) => {
      const options = { duration: DURATION, action: see(run?.runId) };
      if (type === "scenario:completed") {
        const { said, kind } = ENDED[run?.verdict ?? "not_graded"];
        const why = run ? ` ${explainVerdict(run)}` : "";
        toast[kind](`${t(said, { name })}${why}${tempoNote(tempo)}`, options);
      } else if (type === "scenario:stopped" && tempo && tempo.during !== tempo.after) {
        // Whoever stopped it knows that; that it changed the tempo is news.
        toast.info(t("{name} stopped.{tempo}", { name, tempo: tempoNote(tempo) }), options);
      }
    });
    const offRepeatable = client.onRepeatableRun(
      ({ state, scenario, seed, verdict, runId, error }) => {
        const name = t("{scenario} with seed {seed}", {
          scenario: scenario ?? "",
          seed: seed ?? "",
        });
        if (state === "completed") {
          const { said, kind } = ENDED[verdict ?? "not_graded"];
          toast[kind](t(said, { name }), { duration: DURATION, action: see(runId) });
        } else if (state === "failed") {
          toast.error(t("{name} could not run: {error}", { name, error: error ?? "" }));
        }
      }
    );
    return () => {
      offLive();
      offRepeatable();
    };
  }, []);
}
