import client from "@/utils/client";
import { pauseSimulation, runWithToast, startSimulation } from "@/lib/transport";
import type { HeatzoneEditor } from "@/hooks/useHeatzoneEditor";
import { DispatchState } from "@/hooks/useDispatchState";
import type { InteractionModeKind } from "@/hooks/useInteractionMode";
import { MODE_LAUNCH_ITEMS, type ModeDescriptor } from "@/Dock/modeDescriptors";
import { DOCK_SECTIONS } from "@/Dock/dockSections";
import { SPEED_PRESETS, speedDescription } from "@/Dock/tempoScale";
import { isLayerOn, VISIBILITY_LAYERS } from "@/Map/visibilityLayers";
import type { Modifiers, ReplayStatus, StartOptions } from "@/types";
import {
  ClockIcon,
  CloseIcon,
  Directions,
  FastForward,
  FitIcon,
  FollowIcon,
  Pause,
  Play,
  Record,
  Reset,
  SeedIcon,
  Stop,
  TiltIcon,
  TrashIcon,
  WarningTriangle,
  ZoomIn,
  ZoomOut,
} from "@/components/Icons";
import { Keyboard } from "lucide-react";
import { controlsRef } from "@/components/Map/providers/controls";
import { fitNetwork } from "@/Zoom/fitNetwork";
import type { DockNavigation } from "@/hooks/useDockNavigation";
import type { PaletteAction } from "./types";
import { t } from "@/i18n";

/** Replay speeds offered by the dock's replay rail. */
const REPLAY_SPEEDS = [1, 2, 4] as const;

export interface CommandDeps {
  /**
   * The dock's panel navigation, lifted to `App.tsx` and shared with `Dock`.
   * Opening a panel from here and clicking the dock's own cluster button are
   * the same state transition, so the two can never disagree.
   */
  dock: DockNavigation;

  /** Simulation transport (dock Playback cluster). */
  running: boolean;
  options: StartOptions;
  /** Asks first when there is a run to lose, like the dock's Reset. */
  onReset: () => void;

  isRecording: boolean;
  onStartRecording: () => Promise<void>;
  onStopRecording: () => Promise<unknown>;

  /** Replay transport (the dock's centre slot while replaying). */
  replayStatus: ReplayStatus;
  onPauseReplay: () => Promise<void>;
  onResumeReplay: () => Promise<void>;
  onStopReplay: () => Promise<void>;
  onSetReplaySpeed: (speed: number) => Promise<void>;

  /**
   * The active map mode as the dock describes it (null while browsing), and the
   * guarded way into one. The palette lists the same four tools the dock's
   * launcher does, with the same labels, and offers the active mode's own exit
   * and primary action rather than re-deriving either.
   */
  modeDescriptor: ModeDescriptor | null;
  onStartMode: (kind: InteractionModeKind) => void;

  /**
   * Dispatch specifics the mode rail doesn't carry. Spread into primitives
   * rather than taking the whole `DispatchFlow` (a fresh object literal every
   * render) so callers can usefully memoize the built action list.
   */
  dispatchState: DispatchState;
  assignmentCount: number;
  hasFailedDispatches: boolean;
  onDispatch: () => Promise<void>;
  onRetryFailedDispatches: () => void;

  /**
   * Device fault injection. `faultsArmed` flips the entry between arming and
   * disarming; `onClearFaultState` is always offered so a run can be restarted
   * from a known device state without opening the panel.
   */
  faultsArmed: boolean;
  onToggleFaults: () => void;
  onClearFaultState: () => void;

  /** Monitor panel. */
  onCreateRandomIncident: () => Promise<void>;
  heatzones: Pick<HeatzoneEditor, "seed" | "clearAll">;

  /** Layer visibility — the same state the map's left rail flips. */
  modifiers: Modifiers;
  /** False once the open map is known to have no building data. */
  hasBuildings: boolean;
  onChangeModifiers: <T extends keyof Modifiers>(name: T) => (value: Modifiers[T]) => void;

  /** The selected vehicle, and whether the camera is staying with it. */
  follow?: { name: string; on: boolean; onToggle: () => void };

  /** Clears the current vehicle/POI/road selection (map Escape equivalent). */
  onClearSelection: () => void;

  /** Opens the list of keyboard shortcuts. */
  onShowShortcuts: () => void;
}

/**
 * Every action the dock exposes, as palette entries. Built entirely from
 * handlers `App.tsx` owns — including `dock`, the dock's own panel navigation
 * — so the palette never reaches into rendered markup to drive the UI.
 *
 * Entries are state-aware: the transport reads "Pause simulation" while
 * running, replay controls only appear during a replay, and dispatch actions
 * only appear once they would do something.
 */
export function buildCommands(deps: CommandDeps): PaletteAction[] {
  const {
    dock,
    running,
    options,
    onReset,
    isRecording,
    onStartRecording,
    onStopRecording,
    replayStatus,
    onPauseReplay,
    onResumeReplay,
    onStopReplay,
    onSetReplaySpeed,
    modeDescriptor,
    onStartMode,
    dispatchState,
    assignmentCount,
    hasFailedDispatches,
    onDispatch,
    onRetryFailedDispatches,
    faultsArmed,
    onToggleFaults,
    onClearFaultState,
    onCreateRandomIncident,
    heatzones,
    modifiers,
    hasBuildings,
    onChangeModifiers,
    follow,
    onClearSelection,
    onShowShortcuts,
  } = deps;

  const replaying = replayStatus.mode === "replay";
  const actions: PaletteAction[] = [];

  // ── Simulation transport ───────────────────────────────────────────
  actions.push(
    running
      ? {
          id: "sim-pause",
          label: t("Pause simulation"),
          keywords: "stop halt playback transport",
          hint: t("Simulation"),
          icon: <Pause />,
          run: () => void pauseSimulation(),
        }
      : {
          id: "sim-start",
          label: t("Start simulation"),
          keywords: "play run resume playback transport",
          hint: t("Simulation"),
          icon: <Play />,
          run: () => void startSimulation(options),
        },
    {
      id: "sim-reset",
      label: t("Reset simulation"),
      keywords: "restart clear",
      hint: t("Simulation"),
      icon: <Reset />,
      run: onReset,
    },
    isRecording
      ? {
          id: "recording-stop",
          label: t("Stop recording"),
          keywords: "capture save session",
          hint: t("Recording"),
          icon: <Stop />,
          run: () => void onStopRecording(),
        }
      : {
          id: "recording-start",
          label: t("Start recording"),
          keywords: "capture session",
          hint: t("Recording"),
          icon: <Record />,
          run: () => void onStartRecording(),
        }
  );

  // ── Tempo (dock Tempo cluster) ─────────────────────────────────────
  for (const preset of SPEED_PRESETS) {
    actions.push({
      id: `tempo-${preset}`,
      label: t("Set tempo to {preset}×", { preset }),
      keywords: `speed multiplier clock ${speedDescription(preset)}`,
      hint: t("Tempo"),
      icon: <FastForward />,
      run: () =>
        void runWithToast(() => client.setClock({ speedMultiplier: preset }), {
          success: t("Tempo set to {preset}×", { preset }),
          failure: t("Failed to set tempo"),
        }),
    });
  }

  // ── Dock sections ──────────────────────────────────────────────────
  // One entry per section *button*, straight off the same registry the dock
  // row is built from — so every view the dock can show is reachable by name,
  // and a new tab needs no palette work.
  actions.push({
    id: "panel-tempo",
    label: t("Open Tempo panel"),
    keywords: "clock speed time of day",
    hint: t("Panel"),
    icon: <ClockIcon />,
    run: dock.toggleTempo,
  });
  for (const section of DOCK_SECTIONS) {
    for (const tab of section.tabs) {
      actions.push({
        id: `panel-${section.id}-${tab.id}`,
        label: t("Open {label} › {label2}", { label: section.label, label2: tab.label }),
        keywords: `${section.id} ${tab.id} ${section.label} ${tab.label} panel dock section`,
        hint: section.label,
        icon: section.icon,
        run: () => dock.open(section.id, tab.id),
      });
    }
  }
  actions.push({
    id: "panel-close",
    label: t("Collapse dock section"),
    keywords: "dismiss hide close panel",
    hint: t("Panel"),
    icon: <CloseIcon />,
    run: dock.close,
  });

  // ── Map modes ──────────────────────────────────────────────────────
  // The same four the dock's launcher offers, with the same labels — plus the
  // active mode's own exit, so a mode is never left running with no way out
  // that the operator can find from the keyboard.
  if (modeDescriptor) {
    actions.push({
      id: "mode-exit",
      label: `${t(modeDescriptor.exitLabel)} — ${t(modeDescriptor.label).toLowerCase()}`,
      keywords: "exit cancel done leave mode browse",
      hint: t("Mode"),
      icon: modeDescriptor.icon,
      run: modeDescriptor.exit,
    });
  } else {
    for (const item of MODE_LAUNCH_ITEMS) {
      actions.push({
        id: `mode-${item.kind}`,
        label: t(item.label),
        keywords: `${item.label} ${item.description} start mode map`,
        hint: t("Mode"),
        icon: item.icon,
        run: () => onStartMode(item.kind),
      });
    }
  }

  // ── Dispatch specifics ─────────────────────────────────────────────
  if (dispatchState === DispatchState.ROUTE && assignmentCount > 0) {
    actions.push({
      id: "dispatch-run",
      label: t("Dispatch {assignmentCount} selected {value}", {
        assignmentCount,
        value: t(assignmentCount === 1 ? "vehicle" : "vehicles"),
      }),
      keywords: "send route go confirm",
      hint: t("Dispatch"),
      icon: <Directions />,
      run: () => void onDispatch(),
    });
  }
  if (hasFailedDispatches) {
    actions.push({
      id: "dispatch-retry",
      label: t("Retry failed dispatches"),
      keywords: "again errors",
      hint: t("Dispatch"),
      icon: <Reset />,
      run: onRetryFailedDispatches,
    });
  }

  // ── Device faults ──────────────────────────────────────────────────
  actions.push(
    {
      id: "faults-toggle",
      label: faultsArmed ? t("Disarm device faults") : t("Arm device faults"),
      keywords: "fault injection gps clock battery spoof device broken",
      hint: t("Faults"),
      icon: <WarningTriangle />,
      run: onToggleFaults,
    },
    {
      id: "faults-clear-state",
      label: t("Clear device fault state"),
      keywords: "reset battery frozen queue faults device",
      hint: t("Faults"),
      icon: <Reset />,
      run: onClearFaultState,
    }
  );

  // ── Monitor panel actions ──────────────────────────────────────────
  actions.push(
    {
      id: "incident-random",
      label: t("Create random incident"),
      keywords: "accident breakdown hazard monitor",
      hint: t("Monitor"),
      icon: <WarningTriangle />,
      run: () => void onCreateRandomIncident(),
    },
    {
      id: "heatzone-seed",
      label: t("Seed random heat zones"),
      keywords: "generate demand hotspot",
      hint: t("Heat zones"),
      icon: <SeedIcon />,
      run: () => void heatzones.seed(),
    },
    {
      id: "heatzone-clear",
      label: t("Clear all heat zones"),
      keywords: "delete remove hotspot",
      hint: t("Heat zones"),
      icon: <TrashIcon />,
      run: () => void heatzones.clearAll(),
    }
  );

  // ── Layer visibility (the map's left rail) ─────────────────────────
  // Same table the rail renders, so the palette can't miss a layer the way it
  // missed Density and Jobs while it kept a copy of the list.
  for (const layer of VISIBILITY_LAYERS) {
    const { key, label, icon } = layer;
    // The rail's key stays, with the reason beside it; an entry here would run
    // and change nothing.
    if (key === "showBuildings" && !hasBuildings) continue;
    const on = isLayerOn(layer, modifiers);
    actions.push({
      id: `toggle-${key}`,
      label: `${on ? t("Hide") : t("Show")} ${label}`,
      keywords: `toggle layer visibility ${label}`,
      hint: t("Visibility"),
      icon,
      run: () => onChangeModifiers(key)(!on),
    });
  }

  // ── Camera (the map-controls cluster, bottom-left) ─────────────────
  // Straight to the map's controls ref, the same object the cluster's buttons
  // call — the camera is the map's own state, not something App threads down.
  actions.push(
    {
      id: "camera-fit-network",
      label: t("Fit network"),
      keywords: "zoom extent whole map camera home reset view",
      hint: t("Camera"),
      icon: <FitIcon />,
      run: fitNetwork,
    },
    {
      id: "camera-zoom-in",
      label: t("Zoom in"),
      keywords: "closer magnify camera view",
      hint: t("Camera"),
      icon: <ZoomIn />,
      run: () => controlsRef.zoomIn(),
    },
    {
      id: "camera-zoom-out",
      label: t("Zoom out"),
      keywords: "further out wider camera view",
      hint: t("Camera"),
      icon: <ZoomOut />,
      run: () => controlsRef.zoomOut(),
    },
    {
      id: "camera-tilt",
      label: t("Tilt map"),
      keywords: "pitch 3d perspective buildings flat camera view",
      hint: t("Camera"),
      icon: <TiltIcon />,
      run: () => controlsRef.toggleTilt(),
    }
  );
  if (follow) {
    actions.push({
      id: "camera-follow",
      label: follow.on
        ? t("Stop following {name}", { name: follow.name })
        : t("Follow {name}", { name: follow.name }),
      keywords: "track vehicle camera keep in view",
      hint: t("Camera"),
      icon: <FollowIcon />,
      run: follow.onToggle,
    });
  }

  // ── Replay transport (only while a recording is playing back) ──────
  if (replaying) {
    actions.push(
      replayStatus.paused
        ? {
            id: "replay-resume",
            label: t("Resume replay"),
            keywords: "play playback recording",
            hint: t("Replay"),
            icon: <Play />,
            run: () => void onResumeReplay(),
          }
        : {
            id: "replay-pause",
            label: t("Pause replay"),
            keywords: "playback recording",
            hint: t("Replay"),
            icon: <Pause />,
            run: () => void onPauseReplay(),
          },
      {
        id: "replay-stop",
        label: t("Stop replay"),
        keywords: "exit playback live",
        hint: t("Replay"),
        icon: <Stop />,
        run: () => void onStopReplay(),
      }
    );
    for (const speed of REPLAY_SPEEDS) {
      actions.push({
        id: `replay-speed-${speed}`,
        label: t("Set replay speed to {speed}×", { speed }),
        keywords: "playback rate faster slower",
        hint: t("Replay"),
        icon: <FastForward />,
        run: () => void onSetReplaySpeed(speed),
      });
    }
  }

  // ── Selection ──────────────────────────────────────────────────────
  actions.push({
    id: "selection-clear",
    label: t("Clear selection"),
    keywords: "deselect unselect vehicle poi road",
    hint: t("Selection"),
    icon: <CloseIcon />,
    run: onClearSelection,
  });

  // ── Help ───────────────────────────────────────────────────────────
  actions.push({
    id: "help-shortcuts",
    label: t("Keyboard shortcuts"),
    keywords: "help keys hotkeys list",
    hint: "?",
    icon: <Keyboard />,
    run: onShowShortcuts,
  });

  return actions;
}
