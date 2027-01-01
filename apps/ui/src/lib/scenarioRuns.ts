import type { StatusTone } from "@/Dock/DockPanelKit";
import { t } from "@/i18n";
import type {
  ApiResponse,
  JobAssignmentStrategy,
  ScenarioAssertionState,
  ScenarioRunResult,
  ScenarioRunSummary,
  ScenarioVerdict,
} from "@/types";

export const VERDICT: Record<ScenarioVerdict, { label: string; tone: StatusTone }> = {
  pending: { label: t("In progress"), tone: "accent" },
  passed: { label: t("Passed"), tone: "ok" },
  failed: { label: t("Failed"), tone: "error" },
  not_graded: { label: t("Not graded"), tone: "idle" },
};

export const ASSERTION_STATE: Record<ScenarioAssertionState, { label: string; tone: StatusTone }> =
  {
    pending: { label: t("Pending"), tone: "accent" },
    passed: { label: t("Pass"), tone: "ok" },
    failed: { label: t("Fail"), tone: "error" },
    skipped: { label: t("Skipped"), tone: "idle" },
  };

export const STRATEGY: Record<JobAssignmentStrategy, string> = {
  nearest: t("Nearest"),
  best_eta: t("Best ETA"),
  insertion: t("Insertion"),
  external: t("External dispatcher"),
  manual: t("Manual"),
};

export const countOf = (n: number, thing: string) => `${n} ${t(n === 1 ? thing : `${thing}s`)}`;

/** What a run was started with. Runs of an older simulator only have the seed. */
export function describeSetup({
  seed,
  setup,
}: Pick<ScenarioRunSummary, "seed" | "setup">): string[] {
  const seeded = seed === null ? t("no seed") : t("seed {seed}", { seed });
  if (!setup) return [seeded];
  const strategy = STRATEGY[setup.strategy];
  return [
    setup.mode === "live" ? t("Live") : `${t("Repeatable")}, ${seeded}`,
    setup.forced ? strategy : t("{strategy} by default", { strategy }),
    setup.vehicles === 1
      ? t("{count} vehicle at start", { count: setup.vehicles })
      : t("{count} vehicles at start", { count: setup.vehicles }),
  ];
}

/** Why something from the simulator is not on screen, in words. */
export function loadFailure(what: string, { error, status }: ApiResponse<unknown>): string {
  // Browsers word a request that got no answer each in their own way.
  const unanswered = status === undefined && (!error || /fetch|network|load failed/i.test(error));
  return unanswered
    ? t(
        "Could not load the {what}: the simulator does not answer. This loads by itself once it is back.",
        { what: t(what) }
      )
    : t("Could not load the {what}: {error}", { what: t(what), error: error ?? "" });
}

/** One line on why the run got its verdict. */
export function explainVerdict(run: ScenarioRunResult): string {
  if (run.assertions.length === 0) {
    return t("This scenario has no assertions, so its runs are not graded.");
  }
  if (run.outcome === "stopped") return t("Stopped before the end, so it was not graded.");
  if (run.verdict === "pending")
    return t("Values so far. Assertions are judged when the run ends.");
  const total = run.assertions.length;
  const passed = run.assertions.filter((a) => a.state === "passed").length;
  const held =
    total === 1
      ? t("{passed} of {total} assertion held", { passed, total })
      : t("{passed} of {total} assertions held", { passed, total });
  const errors = run.eventErrors.length;
  const searches = run.routing.failed;
  const broken = [
    ...(errors > 0
      ? [
          errors === 1
            ? t("{count} event failed to run", { count: errors })
            : t("{count} events failed to run", { count: errors }),
        ]
      : []),
    ...(searches > 0
      ? [
          searches === 1
            ? t("{count} route search failed", { count: searches })
            : t("{count} route searches failed", { count: searches }),
        ]
      : []),
  ];
  if (broken.length === 0) return t("{held}.", { held });
  return broken.length === 1
    ? t("{held}, and {broken}.", { held, broken: broken[0] })
    : t("{held}, {broken} and {more}.", { held, broken: broken[0], more: broken[1] });
}

/** A file name the simulator accepts, from any text. */
export function slugify(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 80)
    .replace(/^-+|-+$/g, "");
  return slug || "scenario";
}

/** `spawn_vehicles` as "Spawn vehicles", translated when there is a translation. */
export function humanize(key: string): string {
  const words = key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .toLowerCase();
  return t(words.charAt(0).toUpperCase() + words.slice(1));
}
