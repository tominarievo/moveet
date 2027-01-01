import client from "@/utils/client";
import { runWithToast } from "@/lib/transport";
import { Play } from "@/components/Icons";
import type { PaletteAction } from "./types";
import { t } from "@/i18n";

/**
 * One palette entry per scenario file that can run, looked up when the palette
 * opens: the list is on the simulator's disk and changes without a message.
 */
export async function loadScenarioActions(onRun: () => void): Promise<PaletteAction[]> {
  const { data } = await client.getScenarios();
  return (data ?? [])
    .filter((file) => !file.error)
    .map((file) => {
      const name = file.name || file.fileName;
      return {
        id: `scenario-${file.fileName}`,
        label: t("Run scenario: {name}", { name }),
        keywords: `play test lab ${file.fileName}`,
        hint: t("Scenario"),
        icon: <Play />,
        run: async () => {
          const loaded = await runWithToast(() => client.loadScenarioByName(file.fileName), {
            failure: t("Could not load {name}", { name }),
          });
          if (!loaded) return;
          const started = await runWithToast(() => client.startScenario(), {
            success: t("Running {name}", { name }),
            failure: t("Could not start {name}", { name }),
          });
          if (started) onRun();
        },
      };
    });
}
