import type {
  DeviceFaultConfig,
  DeviceFaultKind,
  DeviceFaultProfile,
  DeviceFaultStatus,
} from "@/types";
import { t } from "@/i18n";

/** Operator-facing wording for the wire's snake_case fault kinds. */
export const FAULT_KIND_LABEL: Record<DeviceFaultKind, string> = {
  frozen_gps: t("frozen"),
  clock_skew: t("clock"),
  duplicate: t("duplicate"),
  out_of_order: t("reordered"),
  battery_dead: t("battery"),
  teleport: t("spoofed"),
  gps_drift: t("drift"),
  signal_loss: t("no signal"),
};

export interface FaultPreset {
  id: string;
  label: string;
  hint: string;
  profile: DeviceFaultProfile;
}

/**
 * Ready-made device profiles.
 *
 * These are the misbehaviours a downstream consumer actually has to survive,
 * each expressed as one named device rather than as six independent probability
 * knobs. Values are deliberately visible-within-a-minute at the default report
 * cadence: a preset that fires once an hour teaches an operator nothing.
 */
export const FAULT_PRESETS: FaultPreset[] = [
  {
    id: "flaky-gps",
    label: t("Flaky GPS"),
    hint: t("The tracker latches its last fix for seconds at a time"),
    profile: {
      frozenGps: { probability: 0.15, minDurationMs: 5_000, maxDurationMs: 20_000 },
    },
  },
  {
    id: "bad-clock",
    label: t("Bad clock"),
    hint: t("Device timestamps run 45s late and drift further as it runs"),
    profile: {
      clockSkew: { offsetMs: -45_000, driftMsPerMinute: 250 },
    },
  },
  {
    id: "chatty",
    label: t("Chatty"),
    hint: t("Retransmits: duplicate samples, and some arriving out of order"),
    profile: {
      duplicate: { probability: 0.25, maxCopies: 2 },
      outOfOrder: { probability: 0.15, holdMs: 4_000 },
    },
  },
  {
    id: "dying-battery",
    label: t("Dying battery"),
    hint: t("Drains fast from 40% and goes silent at 5%"),
    profile: {
      battery: { initialPercent: 40, drainPercentPerHour: 120, dieAtPercent: 5 },
    },
  },
  {
    id: "spoofed",
    label: t("Spoofed"),
    hint: t("Position jumps up to 2km away and holds there briefly"),
    profile: {
      teleport: { probability: 0.08, radiusMeters: 2000, holdMs: 10_000 },
    },
  },
  {
    id: "weak-signal",
    label: t("Weak signal"),
    hint: t("Loses a third of its uplink and delivers the backlog late, back-dated"),
    profile: {
      signal: { lossProbability: 0.35, storeAndForward: true },
    },
  },
  {
    id: "gps-drift",
    label: t("GPS drift"),
    hint: t("The fix wanders about 15m around the true position"),
    profile: {
      gpsDrift: { sigmaMeters: 15, tauSeconds: 30 },
    },
  },
  {
    id: "frozen-gps",
    label: t("Frozen GPS"),
    hint: t("The fix stops moving entirely, ten minutes at a time"),
    profile: {
      frozenGps: { probability: 1, minDurationMs: 600_000, maxDurationMs: 600_000 },
    },
  },
  {
    id: "low-battery",
    label: t("Low battery"),
    hint: t("Starts at 15% and drains slowly; goes silent at 3%"),
    profile: {
      battery: { initialPercent: 15, drainPercentPerHour: 20, dieAtPercent: 3 },
    },
  },
  {
    id: "offline",
    label: t("Offline"),
    hint: t("No uplink at all; the backlog arrives back-dated once it ends"),
    profile: {
      signal: { lossProbability: 1, storeAndForward: true },
    },
  },
  {
    id: "worst-case",
    label: t("Worst case"),
    hint: t("Everything at once — the integration test nobody wants to fail"),
    profile: {
      frozenGps: { probability: 0.1, minDurationMs: 4_000, maxDurationMs: 15_000 },
      clockSkew: { offsetMs: 30_000, driftMsPerMinute: 100 },
      duplicate: { probability: 0.2, maxCopies: 3 },
      outOfOrder: { probability: 0.1, holdMs: 3_000 },
      battery: { initialPercent: 60, drainPercentPerHour: 90, dieAtPercent: 2 },
      teleport: { probability: 0.05, radiusMeters: 1500, holdMs: 8_000 },
    },
  },
];

/** One-line summary of what a profile does, for a list row. */
export function describeProfile(profile: DeviceFaultProfile): string {
  const parts: string[] = [];
  if (profile.frozenGps)
    parts.push(t("freeze {probability}", { probability: pct(profile.frozenGps.probability) }));
  if (profile.clockSkew)
    parts.push(t("skew {offsetMs}s", { offsetMs: Math.round(profile.clockSkew.offsetMs / 1000) }));
  if (profile.duplicate)
    parts.push(t("dupe {probability}", { probability: pct(profile.duplicate.probability) }));
  if (profile.outOfOrder)
    parts.push(t("reorder {probability}", { probability: pct(profile.outOfOrder.probability) }));
  if (profile.battery)
    parts.push(t("battery {initialPercent}%", { initialPercent: profile.battery.initialPercent }));
  if (profile.teleport)
    parts.push(t("spoof {probability}", { probability: pct(profile.teleport.probability) }));
  if (profile.gpsDrift)
    parts.push(t("drift {sigmaMeters}m", { sigmaMeters: profile.gpsDrift.sigmaMeters }));
  if (profile.signal)
    parts.push(
      t("signal loss {lossProbability}", { lossProbability: pct(profile.signal.lossProbability) })
    );
  if (profile.reporting)
    parts.push(t("every {periodMs}s", { periodMs: profile.reporting.periodMs / 1000 }));
  return parts.length > 0 ? parts.join(" · ") : t("nothing armed");
}

/**
 * Devices currently misbehaving in a way an operator would want badged: a fix
 * that isn't moving, a device that has gone silent (dead, or its uplink lost),
 * or a position that isn't real. Withheld/queued samples are in-flight bookkeeping, not a bad device, so
 * they are deliberately excluded. Reads as zero while the layer is disarmed —
 * latched counters from an earlier armed run must not badge a quiet fleet.
 */
export function countMisbehavingDevices(
  config: DeviceFaultConfig | null,
  status: DeviceFaultStatus | null
): number {
  if (!config?.enabled || !status) return 0;
  return status.frozen + status.dead + status.teleporting + (status.signalLost ?? 0);
}

/** Which preset (if any) a profile is, so the panel can mark it as active. */
export function matchPreset(profile: DeviceFaultProfile | undefined): FaultPreset | undefined {
  if (!profile) return undefined;
  const serialized = JSON.stringify(profile);
  return FAULT_PRESETS.find((p) => JSON.stringify(p.profile) === serialized);
}

function pct(probability: number): string {
  return `${Math.round(probability * 100)}%`;
}
