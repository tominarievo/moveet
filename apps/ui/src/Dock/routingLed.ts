import { RouteOff } from "lucide-react";
import type { SimulationStatus } from "@/types";
import type { StatusLed } from "./StatusLeds";
import { t } from "@/i18n";

/**
 * The lamp for a simulator that cannot plan routes, or none while it can. The
 * vehicles still move then, so nothing on the map says that they go nowhere.
 */
export function routingLeds({ routingError }: Pick<SimulationStatus, "routingError">): StatusLed[] {
  if (routingError === undefined) return [];
  return [
    {
      key: "routing",
      icon: RouteOff,
      tone: "error",
      text: t("No routes"),
      title: t("Vehicles drive without a route. {routingError}", { routingError }),
    },
  ];
}
