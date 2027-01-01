import { Button } from "@/components/ui/button";
import type { LoadProblem } from "@/hooks/useLoadProblem";
import { cn } from "@/lib/utils";
import { config } from "@/utils/config";
import { t } from "@/i18n";

interface LoadingOverlayProps {
  visible: boolean;
  /** Why it is taking long, once it has (see `useLoadProblem`). */
  problem?: LoadProblem | null;
  onRetry?: () => void;
}

const Code = ({ children }: { children: React.ReactNode }) => (
  <code className="rounded-sm border border-border px-1 py-px font-mono text-meta text-foreground">
    {children}
  </code>
);

const TITLE: Record<LoadProblem, string> = {
  unreachable: t("The simulator is not answering"),
  blocked: t("The simulator refused this page"),
  unauthorized: t("The simulator wants a token"),
  slow: t("Still loading the map"),
};

function Explanation({ problem }: { problem: LoadProblem }) {
  switch (problem) {
    case "unreachable":
      return (
        <>
          <p>
            {t("Start it with")} <Code>npm run dev:sim</Code>{" "}
            {t("from the repository root, or set")} <Code>VITE_API_URL</Code>{" "}
            {t("if it runs somewhere else.")}
          </p>
          <p>{t("This page connects by itself as soon as it answers.")}</p>
        </>
      );
    case "blocked":
      return (
        <p>
          {t("It is running, but the browser may not read its answers. Add")}{" "}
          <Code>{window.location.origin}</Code> {t("to")} <Code>CORS_ORIGINS</Code>{" "}
          {t("on the simulator and restart it.")}
        </p>
      );
    case "unauthorized":
      return (
        <p>
          {t("It has")} <Code>API_TOKEN</Code> {t("set. Build the UI with the same value in")}{" "}
          <Code>VITE_API_TOKEN</Code>.
        </p>
      );
    case "slow":
      return <p>{t("The simulator is answering. A large road network can take a while.")}</p>;
  }
}

export default function LoadingOverlay({ visible, problem = null, onRetry }: LoadingOverlayProps) {
  return (
    <div
      className={cn(
        "fixed inset-0 z-50 grid place-items-center gap-4 bg-background dotted p-4 transition-opacity duration-slow",
        // The blank spinner lets the pointer through; once there is something
        // to press, the overlay is the page.
        !(visible && problem) && "pointer-events-none",
        !visible && "invisible opacity-0"
      )}
      role="status"
      aria-label={t("Loading map data")}
      aria-hidden={!visible}
    >
      <div className="flex max-w-sm flex-col items-center gap-4 text-center">
        <div className="size-6 animate-spin rounded-full border-2 border-border border-t-accent" />
        {visible && problem ? (
          <>
            <div className="flex flex-col gap-1">
              <p className="text-title font-semibold text-foreground">{TITLE[problem]}</p>
              <p className="break-all font-mono text-label text-muted-foreground">
                {config.apiUrl}
              </p>
            </div>
            <div className="flex flex-col gap-2 text-body text-muted-foreground">
              <Explanation problem={problem} />
            </div>
            {problem !== "slow" && onRetry && (
              <Button size="sm" onClick={onRetry}>
                {t("Retry")}
              </Button>
            )}
          </>
        ) : (
          <span className="text-label text-muted-foreground">{t("Loading…")}</span>
        )}
      </div>
    </div>
  );
}
