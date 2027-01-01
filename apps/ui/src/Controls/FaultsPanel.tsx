import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { NativeSelect, SquaredButton } from "@/components/Inputs";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Chip, Eyebrow, LList, LRow, Tag, mono, type SevTone } from "@/Dock/DockPanelKit";
import { PanelErrorState, PanelLoadingState } from "./PanelPrimitives";
import { CloseIcon } from "@/components/Icons";
import { FAULT_KIND_LABEL, FAULT_PRESETS, describeProfile, matchPreset } from "@/lib/faultPresets";
import { profileEffects } from "@/lib/conditions";
import type { UseFaults } from "@/hooks/useFaults";
import type { DeviceFaultKind, DeviceFaultStatus } from "@/types";
import { t } from "@/i18n";

/** The counters worth a headline; the rest read as per-kind trigger totals. */
const LIVE_METRICS: { key: keyof DeviceFaultStatus; label: string; tone: SevTone }[] = [
  { key: "devices", label: "devices", tone: "idle" },
  { key: "frozen", label: "frozen", tone: "warn" },
  { key: "teleporting", label: "spoofing", tone: "warn" },
  { key: "dead", label: "dead", tone: "error" },
  { key: "held", label: "held", tone: "idle" },
  { key: "queued", label: "queued", tone: "idle" },
];

export interface FaultsPanelProps {
  faults: UseFaults;
  /** Roster used to name profile rows and to arm a specific device. */
  vehicles: { id: string; name: string }[];
  /** Currently selected vehicle, pre-selected in the per-device arming control. */
  selectedVehicleId?: string;
}

/**
 * Device fault injection, as an operator surface.
 *
 * Faults are properties of the simulated DEVICE — a tracker that freezes, skews
 * its clock, retransmits, or dies — so this panel is about arming misbehaviour
 * and watching it happen, not about the vehicles themselves.
 *
 * Profiles are authored from presets rather than a form over all six fault
 * groups: the useful operator question is "make this device flaky", and a
 * 15-field nested form answers a question nobody asked. The REST API stays open
 * for the arbitrary case.
 */
export default function FaultsPanel({ faults, vehicles, selectedVehicleId }: FaultsPanelProps) {
  const { config, status, loading, error } = faults;
  const [targetId, setTargetId] = useState<string>("");
  const [seedDraft, setSeedDraft] = useState<string | null>(null);

  const target = targetId || selectedVehicleId || vehicles[0]?.id || "";

  const nameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const v of vehicles) map.set(v.id, v.name);
    return map;
  }, [vehicles]);

  const vehicleProfiles = Object.entries(config?.vehicles ?? {});
  const activePreset = matchPreset(config?.default);
  const enabled = config?.enabled ?? false;
  // Armed but with nothing to inject: worth saying, since the counters will sit
  // at zero and look like a broken feature.
  const nothingArmed = enabled && !config?.default && vehicleProfiles.length === 0;

  if (loading && !config)
    return <PanelLoadingState>{t("Reading fault configuration…")}</PanelLoadingState>;

  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-2.5 px-4 pb-4 pt-1">
        <div className="flex items-center justify-between gap-2">
          <Eyebrow>{t("Fault layer")}</Eyebrow>
          <label className="flex items-center gap-2 text-meta text-muted-foreground">
            <span>{enabled ? t("Armed") : t("Off")}</span>
            <Switch
              checked={enabled}
              onCheckedChange={(next) => void faults.configure({ enabled: next })}
              aria-label={t("Enable device fault injection")}
            />
          </label>
        </div>

        <div className="flex items-center gap-2">
          <label className="flex flex-1 items-center gap-2 text-meta text-muted-foreground">
            <span className="whitespace-nowrap" title={t("Seeded runs are reproducible")}>
              {t("Seed")}
            </span>
            <Input
              type="number"
              value={seedDraft ?? (config?.seed != null ? String(config.seed) : "")}
              placeholder={t("unseeded")}
              aria-label={t("Fault RNG seed")}
              onChange={(e) => setSeedDraft(e.target.value)}
              onBlur={() => {
                if (seedDraft === null) return;
                const parsed = Number(seedDraft);
                setSeedDraft(null);
                if (!Number.isInteger(parsed)) return;
                if (parsed === config?.seed) return;
                void faults.configure({ seed: parsed });
              }}
              className={cn(mono, "h-7 w-24 text-meta")}
            />
          </label>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void faults.reset()}
            title={t(
              "Clear dead batteries, frozen windows and withheld samples. Keeps the configuration."
            )}
          >
            {t("Clear state")}
          </Button>
        </div>

        {nothingArmed && (
          <p className="rounded-md bg-status-warn/10 px-3 py-2 text-meta text-foreground">
            {t(
              "Armed, but no profile is set. Pick an effect for every vehicle, or for one device below."
            )}
          </p>
        )}
      </div>

      {error ? (
        <div className="px-4 pb-2">
          <PanelErrorState>{error}</PanelErrorState>
        </div>
      ) : null}

      {/* ── Live device state ─────────────────────────────────────── */}
      <div className="flex flex-col gap-2 px-4 pb-3">
        <Eyebrow>{t("Live")}</Eyebrow>
        <div className="grid grid-cols-3 gap-x-4 gap-y-2.5 rounded-control border border-border-soft px-3 py-2.5">
          {LIVE_METRICS.map(({ key, label, tone }) => {
            const value = (status?.[key] as number | undefined) ?? 0;
            return (
              <div key={key} className="flex flex-col-reverse">
                <span
                  className={cn(
                    mono,
                    "text-title font-semibold leading-tight",
                    value === 0
                      ? "text-muted-foreground"
                      : tone === "error"
                        ? "text-status-error"
                        : tone === "warn"
                          ? "text-status-warn"
                          : "text-foreground"
                  )}
                >
                  {value}
                </span>
                <span className="text-meta text-muted-foreground first-letter:uppercase">
                  {label}
                </span>
              </div>
            );
          })}
        </div>
        {status && <TriggerCounts counts={status.counts} />}
      </div>

      {/* ── Fleet-wide profile ────────────────────────────────────── */}
      <div className="flex flex-col gap-2 px-4 pb-3">
        <div className="flex items-center justify-between gap-2">
          <Eyebrow>{t("On every vehicle")}</Eyebrow>
          {config?.default && (
            <button
              type="button"
              className="rounded-sm text-meta text-muted-foreground underline-offset-2 focus-ring hover:text-foreground hover:underline"
              onClick={() => void faults.configure({ default: null })}
            >
              {t("Clear")}
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1">
          {FAULT_PRESETS.map((preset) => {
            const active = activePreset?.id === preset.id;
            return (
              <Chip
                key={preset.id}
                title={preset.hint}
                pressed={active}
                onClick={() => void faults.configure({ default: preset.profile })}
              >
                {preset.label}
              </Chip>
            );
          })}
        </div>
        <p className={cn(mono, "text-meta text-muted-foreground")}>
          {config?.default ? describeProfile(config.default) : t("No effect on every vehicle")}
        </p>
      </div>

      {/* ── Per-device profiles ───────────────────────────────────── */}
      <div className="flex flex-col gap-2 px-4 pb-2">
        <Eyebrow>{t("On one vehicle")}</Eyebrow>
        <div className="flex items-center gap-1.5">
          <NativeSelect
            value={target}
            aria-label={t("Vehicle to arm")}
            onChange={(e) => setTargetId(e.target.value)}
            className="flex-1"
          >
            {vehicles.length === 0 && <option value="">{t("No vehicles")}</option>}
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect
            defaultValue=""
            aria-label={t("Fault preset to arm")}
            disabled={!target}
            onChange={(e) => {
              const preset = FAULT_PRESETS.find((p) => p.id === e.target.value);
              if (!preset || !target) return;
              void faults.setVehicleProfile(target, preset.profile);
              e.target.value = "";
            }}
          >
            <option value="">{t("Pick an effect…")}</option>
            {FAULT_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>

      {vehicleProfiles.length === 0 ? (
        <p className="px-4 pb-4 text-meta text-muted-foreground">
          {t("No vehicle has effects of its own")}
        </p>
      ) : (
        <LList className="border-t border-border-soft pb-2">
          {vehicleProfiles.map(([vehicleId, profile]) => (
            <LRow
              key={vehicleId}
              tone="warn"
              primary={nameById.get(vehicleId) ?? vehicleId}
              secondary={`${profileEffects(profile).join(", ")} · ${describeProfile(profile)}`}
              meta={
                <SquaredButton
                  className="flex-shrink-0"
                  icon={<CloseIcon />}
                  variant="ghost"
                  tone="danger"
                  aria-label={t("Clear fault profile for {nameById}", {
                    nameById: nameById.get(vehicleId) ?? vehicleId,
                  })}
                  title={t("Clear this device's profile")}
                  onClick={() => void faults.clearVehicleProfile(vehicleId)}
                />
              }
            />
          ))}
        </LList>
      )}
    </div>
  );
}

/** Cumulative per-kind trigger totals since the last state clear. */
function TriggerCounts({ counts }: { counts: Record<DeviceFaultKind, number> }) {
  const fired = (Object.entries(counts) as [DeviceFaultKind, number][]).filter(([, n]) => n > 0);
  if (fired.length === 0) {
    return <p className="text-meta text-muted-foreground">{t("No faults injected yet")}</p>;
  }
  return (
    <div className="flex flex-wrap gap-1">
      {fired.map(([kind, n]) => (
        <Tag key={kind} tone="warn">
          {FAULT_KIND_LABEL[kind]} {n}
        </Tag>
      ))}
    </div>
  );
}
