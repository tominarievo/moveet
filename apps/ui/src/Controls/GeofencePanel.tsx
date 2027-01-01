import { useState } from "react";
import type { GeoFence, GeoFenceEvent } from "@moveet/shared-types";
import { SquaredButton } from "@/components/Inputs";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { showOnMap } from "@/lib/mapFocus";
import { count } from "@/lib/plural";
import { formatSimulatedTime } from "@/lib/simulatedTime";
import { toLatLng } from "@/utils/coordinates";
import { cn } from "@/lib/utils";
import { MAX_GEOFENCE_ALERTS } from "@/hooks/useGeofenceManager";
import { geofenceColor } from "@/Map/Geofence/geofenceColors";
import { GeofenceIcon, TrashIcon } from "@/components/Icons";
import {
  CreateButton,
  PanelBadge,
  PanelBody,
  PanelEmptyState,
  PanelHeader,
  PanelSectionLabel,
  PanelToolbar,
} from "./PanelPrimitives";
import { LRow, LList, Tag, mono } from "@/Dock/DockPanelKit";
import { t } from "@/i18n";

interface GeofencePanelProps {
  fences: GeoFence[];
  onFenceToggle: (id: string) => void;
  onFenceDelete: (id: string) => void;
  alerts: GeoFenceEvent[];
  drawingActive: boolean;
  vertexCount: number;
  onStartDrawing: () => void;
  onCancelDrawing: () => void;
  onConfirmDrawing: () => void;
}

const RECENT_ALERTS = 5;

export default function GeofencePanel({
  fences,
  onFenceToggle,
  onFenceDelete,
  alerts,
  drawingActive,
  vertexCount,
  onStartDrawing,
  onCancelDrawing,
  onConfirmDrawing,
}: GeofencePanelProps) {
  const canConfirm = vertexCount >= 3;
  const [allAlerts, setAllAlerts] = useState(false);
  const olderDropped = alerts.length >= MAX_GEOFENCE_ALERTS;
  const shownAlerts = allAlerts ? alerts : alerts.slice(0, RECENT_ALERTS);
  const off = fences.filter((fence) => !fence.active).length;
  const summary = drawingActive
    ? vertexCount === 0
      ? t("Click on the map to add points")
      : vertexCount < 3
        ? t("{count}, need at least 3", { count: count(vertexCount, "point") })
        : t("{vertexCount} points, ready to confirm", { vertexCount })
    : fences.length === 0
      ? t("No geofences")
      : `${count(fences.length, "geofence")}${off ? t(", {off} off", { off }) : ""}`;

  return (
    <>
      <PanelHeader
        title={t("Geofences")}
        subtitle={
          fences.length === 0
            ? t("No geofences defined. Draw one on the map.")
            : t("{count} defined", { count: count(fences.length, "geofence") })
        }
        badge={<PanelBadge tone="active">{fences.length}</PanelBadge>}
      />

      <PanelBody className="gap-3">
        <PanelToolbar summary={summary}>
          {drawingActive ? (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={onCancelDrawing}
                title={t("Cancel drawing (Esc)")}
              >
                {t("Cancel")}
              </Button>
              <Button
                size="sm"
                variant="default"
                onClick={onConfirmDrawing}
                disabled={!canConfirm}
                title={t("Finish drawing and name the geofence")}
              >
                {t("Confirm")}
              </Button>
            </>
          ) : (
            <CreateButton
              id="draw-geofence"
              onClick={onStartDrawing}
              title={t("Outline an area on the map")}
            >
              {t("Draw geofence")}
            </CreateButton>
          )}
        </PanelToolbar>

        {fences.length === 0 ? (
          <PanelEmptyState icon={<GeofenceIcon />} title={t("No geofences yet")}>
            {t("Draw one on the map to be told when a vehicle enters or leaves it.")}
          </PanelEmptyState>
        ) : (
          <LList className="-mt-3">
            {fences.map((fence) => (
              <LRow
                key={fence.id}
                lead={
                  <span
                    aria-hidden="true"
                    data-testid={`swatch-${fence.id}`}
                    className={cn("size-2.5 rounded-sm", !fence.active && "opacity-40")}
                    style={{ backgroundColor: geofenceColor(fence) }}
                  />
                }
                onSelect={() => showOnMap(...fence.polygon.map(toLatLng))}
                selectLabel={t("Show {name} on the map", { name: fence.name })}
                primary={fence.name}
                badge={
                  <Tag tone="idle">
                    <span className="capitalize">{t(fence.type)}</span>
                  </Tag>
                }
                secondary={fence.active ? t("Alerts on") : t("Alerts off")}
                meta={
                  <>
                    <Switch
                      checked={fence.active}
                      onCheckedChange={() => onFenceToggle(fence.id)}
                      aria-label={
                        fence.active
                          ? t("Deactivate {name}", { name: fence.name })
                          : t("Activate {name}", { name: fence.name })
                      }
                    />
                    <SquaredButton
                      icon={<TrashIcon />}
                      variant="ghost"
                      tone="danger"
                      aria-label={t("Delete {name}", { name: fence.name })}
                      title={t("Delete {name}", { name: fence.name })}
                      onClick={() => onFenceDelete(fence.id)}
                    />
                  </>
                }
              />
            ))}
          </LList>
        )}

        <div className="flex flex-col gap-1 border-t border-border-soft pt-3">
          <div className="flex min-h-6 items-center justify-between">
            <PanelSectionLabel>
              {t("Alerts")}
              {alerts.length > shownAlerts.length && (
                <span className="font-normal text-muted-foreground">
                  {t(", last {count} of {value}{count2}", {
                    count: shownAlerts.length,
                    value: olderDropped ? t("the latest ") : "",
                    count2: alerts.length,
                  })}
                </span>
              )}
            </PanelSectionLabel>
            {alerts.length > RECENT_ALERTS && (
              <button
                type="button"
                aria-expanded={allAlerts}
                onClick={() => setAllAlerts((all) => !all)}
                className="rounded-md px-1 py-0.5 text-meta text-muted-foreground hover:text-foreground focus-ring"
              >
                {allAlerts ? t("Show fewer") : t("Show all {count}", { count: alerts.length })}
              </button>
            )}
          </div>
          {alerts.length === 0 ? (
            <span className="text-meta text-muted-foreground">{t("No crossings yet.")}</span>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {shownAlerts.map((alert, i) => (
                <li
                  key={`${alert.fenceId}-${alert.vehicleId}-${alert.timestamp}-${i}`}
                  className="flex items-baseline gap-2 text-meta"
                >
                  <span className="min-w-0 flex-1 break-words text-foreground">
                    {t(
                      alert.event === "enter"
                        ? "{vehicle} entered {fence}"
                        : "{vehicle} left {fence}",
                      {
                        vehicle: alert.vehicleName,
                        fence: alert.fenceName,
                      }
                    )}
                  </span>
                  <span className={cn(mono, "whitespace-nowrap text-meta text-muted-foreground")}>
                    {formatSimulatedTime(Date.parse(alert.timestamp), { seconds: true })}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {allAlerts && olderDropped && (
            <span className="text-meta text-muted-foreground">
              {t("Only the latest {MAX_GEOFENCE_ALERTS} are kept.", { MAX_GEOFENCE_ALERTS })}
            </span>
          )}
        </div>
      </PanelBody>
    </>
  );
}
