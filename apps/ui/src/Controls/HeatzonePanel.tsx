import { useCallback } from "react";
import { cn } from "@/lib/utils";
import { useHeatzones } from "@/hooks/useHeatzones";
import { useHeatzoneEditorContext } from "@/data/HeatzoneEditorContext";
import { useModeEntry } from "@/data/ModeEntryContext";
import { HeatZone as HeatZoneIcon, TrashIcon } from "@/components/Icons";
import { SquaredButton } from "@/components/Inputs";
import { Button } from "@/components/ui/button";
import { LList, LRow, Tag, mono } from "@/Dock/DockPanelKit";
import { count } from "@/lib/plural";
import { CreateButton, PanelBody, PanelEmptyState, PanelToolbar } from "./PanelPrimitives";
import { t, tc } from "@/i18n";

/**
 * Heat Zones section (a Monitor tab). Authoring lives here rather than in the
 * primary transport dock: heat zones are a secondary control. Drawing, seeding,
 * and clearing are driven through the shared `useHeatzoneEditor` context, and
 * the list mirrors the map - click a row to select/edit it (the on-map inspector
 * handles intensity + delete too). This mirrors the GeofencePanel pattern.
 */
export default function HeatzonePanel({
  hidden = false,
  onShow,
}: {
  /** The map does not draw the zones, because their layer is off on this page. */
  hidden?: boolean;
  onShow?: () => void;
}) {
  const zones = useHeatzones();
  const editor = useHeatzoneEditorContext();
  // Drawing is a map mode like any other, so it starts through the shared
  // guard rather than flipping the editor's own flag behind the dock's back.
  const modeEntry = useModeEntry();

  const handleClear = useCallback(() => {
    if (zones.length === 0) return;
    if (window.confirm(t("Remove all heat zones? This cannot be undone."))) editor.clearAll();
  }, [zones.length, editor]);

  return (
    <PanelBody className="gap-3">
      <PanelToolbar
        summary={
          editor.isDrawing
            ? t("Drag on the map to draw one")
            : zones.length === 0
              ? t("No heat zones")
              : count(zones.length, "heat zone")
        }
      >
        {editor.isDrawing ? (
          <Button variant="outline" size="sm" onClick={editor.stopDraw} title={t("Stop drawing")}>
            {t("Done")}
          </Button>
        ) : (
          <>
            {zones.length > 0 && (
              <Button
                size="sm"
                variant="ghost"
                onClick={handleClear}
                title={t("Remove all heat zones")}
              >
                {tc("delete", "Clear all")}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => editor.seed()}
              title={t("Append randomly generated heat zones")}
            >
              {t("Seed random")}
            </Button>
            <CreateButton
              id="draw-heat-zone"
              onClick={() => modeEntry.start("draw-heatzone")}
              title={t("Draw a heat zone on the map (freehand lasso)")}
            >
              {t("Draw heat zone")}
            </CreateButton>
          </>
        )}
      </PanelToolbar>

      {hidden && zones.length > 0 && !editor.isDrawing && (
        <div className="flex items-center justify-between gap-2 text-meta text-muted-foreground">
          {t("Not drawn on the map: the layer is off")}
          <Button size="sm" variant="ghost" onClick={onShow}>
            {t("Show on map")}
          </Button>
        </div>
      )}

      {/* Zone list */}
      {zones.length === 0 ? (
        <PanelEmptyState icon={<HeatZoneIcon />} title={t("No heat zones")}>
          {t("Vehicles slow down inside one. Draw it on the map, or seed a few at random.")}
        </PanelEmptyState>
      ) : (
        <LList className="-mt-3">
          {zones.map((z, i) => {
            const selected = z.properties.id === editor.selectedId;
            const name = t("Heat zone {i}", { i: i + 1 });
            return (
              <LRow
                key={z.properties.id}
                selected={selected}
                onSelect={() => editor.select(z.properties.id)}
                primary={name}
                badge={selected && <Tag tone="accent">{t("Editing")}</Tag>}
                meta={
                  <>
                    <span className={cn(mono, "text-meta text-muted-foreground")}>
                      {t("{intensity}% intensity", {
                        intensity: Math.round(z.properties.intensity * 100),
                      })}
                    </span>
                    <SquaredButton
                      icon={<TrashIcon />}
                      variant="ghost"
                      tone="danger"
                      aria-label={t("Delete heat zone {i}", { i: i + 1 })}
                      title={t("Delete heat zone {i}", { i: i + 1 })}
                      onClick={() => editor.remove(z.properties.id)}
                    />
                  </>
                }
              />
            );
          })}
        </LList>
      )}
    </PanelBody>
  );
}
