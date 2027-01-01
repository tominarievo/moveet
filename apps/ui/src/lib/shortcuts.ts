import { t } from "@/i18n";

/**
 * Every keyboard shortcut, as the shortcuts dialog lists them and the tooltips
 * print them. `press` is the `KeyboardEvent.key` the one dispatcher
 * (`useInteractionKeyboard`) answers to; a test holds the two together, so
 * this list cannot promise a key that does nothing. Entries without it are
 * answered elsewhere, or only inside a mode.
 */
export interface Shortcut {
  keys: string[];
  label: string;
  press?: string;
}

export interface ShortcutGroup {
  title: string;
  shortcuts: Shortcut[];
}

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: t("Simulation"),
    shortcuts: [
      { keys: ["Space"], label: t("Start or pause, also a replay"), press: " " },
      { keys: ["["], label: t("Slower tempo"), press: "[" },
      { keys: ["]"], label: t("Faster tempo"), press: "]" },
      { keys: ["R"], label: t("Start or stop recording"), press: "r" },
      { keys: ["Shift", "R"], label: t("Reset the run"), press: "R" },
    ],
  },
  {
    title: t("Find"),
    shortcuts: [
      { keys: ["/"], label: t("Search the map"), press: "/" },
      { keys: ["⌘ or Ctrl", "K"], label: t("Search everything, with actions") },
      { keys: ["?"], label: t("Show this list"), press: "?" },
    ],
  },
  {
    title: t("Map tools"),
    shortcuts: [
      { keys: ["D"], label: t("Dispatch vehicles"), press: "d" },
      { keys: ["J"], label: t("Place a job"), press: "j" },
      { keys: ["G"], label: t("Draw a geofence"), press: "g" },
      { keys: ["H"], label: t("Draw a heat zone"), press: "h" },
      { keys: ["Enter"], label: t("Confirm the active tool") },
      {
        keys: ["Esc"],
        label: t("Leave the tool, then the selection, then the panel"),
        press: "Escape",
      },
    ],
  },
  {
    title: t("Camera"),
    shortcuts: [
      { keys: ["+"], label: t("Zoom in"), press: "+" },
      { keys: ["-"], label: t("Zoom out"), press: "-" },
      { keys: ["0"], label: t("Fit the network"), press: "0" },
      { keys: ["T"], label: t("Tilt"), press: "t" },
      { keys: ["F"], label: t("Follow the selected vehicle"), press: "f" },
    ],
  },
];
