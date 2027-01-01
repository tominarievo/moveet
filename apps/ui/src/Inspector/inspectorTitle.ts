import type { POI, Road, Vehicle } from "@/types";
import { t } from "@/i18n";

/** The title the console's header shows for whatever is selected. */
export function inspectorTitle(vehicle?: Vehicle, poi?: POI, road?: Road): string {
  if (vehicle) return vehicle.name;
  if (poi) return poi.name ?? t("Point of interest");
  if (road) return road.name || t("Unnamed road");
  return t("Inspect");
}
