import type { ReactNode } from "react";
import type { Modifiers } from "@/types";
import {
  BuildingIcon,
  CarIcon,
  FlagIcon,
  GaugeIcon,
  HeatmapIcon,
  HeatZone,
  JobIcon,
  LayersIcon,
  POI,
  Road,
  SignalIcon,
  TrafficIcon,
  TrailIcon,
} from "@/components/Icons";
import { t } from "@/i18n";

/**
 * What the map can draw, as one table.
 *
 * The left rail renders it as icon keys and the command palette turns it into
 * "Show/Hide …" entries, so a new layer is one row here and it appears in both.
 * The previous split — a labelled switch list in the Settings panel plus a
 * hand-maintained copy in `commands.tsx` — had already drifted: Density and Jobs
 * were toggleable in the panel and missing from the palette.
 *
 * Order is the reading order of the rail, in three groups: the ground (roads and
 * what belongs to them), the fleet on it, and the work the fleet is given.
 */
export interface VisibilityLayer {
  key: keyof Modifiers;
  /** Accessible name of the key, and the noun in the palette entry. */
  label: string;
  icon: ReactNode;
  /** Which run of keys it stands in; the rail draws a line between two runs. */
  group: "ground" | "fleet" | "work";
  /** Drawn while its modifier is absent. */
  onByDefault?: true;
}

/** Whether a layer is switched on. */
export function isLayerOn({ key, onByDefault }: VisibilityLayer, modifiers: Modifiers): boolean {
  return modifiers[key] ?? onByDefault ?? false;
}

export const VISIBILITY_LAYERS: VisibilityLayer[] = [
  { key: "showDirections", label: t("Network"), icon: <Road />, group: "ground" },
  {
    key: "showTrafficOverlay",
    label: t("Traffic colours"),
    icon: <TrafficIcon />,
    group: "ground",
  },
  { key: "showBuildings", label: t("Buildings"), icon: <BuildingIcon />, group: "ground" },
  {
    key: "showSignals",
    label: t("Signals"),
    icon: <SignalIcon />,
    onByDefault: true,
    group: "ground",
  },
  { key: "showSpeedLimits", label: t("Speed limits"), icon: <GaugeIcon />, group: "ground" },
  { key: "showPOIs", label: t("POIs"), icon: <POI />, group: "ground" },
  { key: "showVehicles", label: t("Vehicles"), icon: <CarIcon />, group: "fleet" },
  { key: "showBreadcrumbs", label: t("Trails"), icon: <TrailIcon />, group: "fleet" },
  { key: "showDensity", label: t("Density"), icon: <LayersIcon />, group: "fleet" },
  { key: "showHeatmap", label: t("Heatmap"), icon: <HeatmapIcon />, group: "fleet" },
  { key: "showJobs", label: t("Jobs"), icon: <JobIcon />, group: "work" },
  { key: "showStartPoints", label: t("Start points"), icon: <FlagIcon />, group: "work" },
  { key: "showHeatzones", label: t("Heat zones"), icon: <HeatZone />, group: "work" },
];
