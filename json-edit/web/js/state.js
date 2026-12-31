// Explicit ownership of UI state.
//
// - mapState: display/draft geometry state for the canvas view. It is not the
//   persisted config unless copied into the draft and validated by
//   collectEditorConfig().
// - editorState.validatedConfig: last loaded/saved validated stores config. It
//   is only used as a base for preserving unknown fields when collecting the
//   next validated config.
// - editorState.draft: raw form snapshot (strings, including empty or
//   intermediate values). It is kept separate from validatedConfig so that
//   incomplete input is never coerced during editing/history operations.
// - editorState.dirty / presetName: persistence UI state.

export const mapState = {
  canvas: null,
  ctx: null,
  width: 0,
  height: 0,
  dpr: 1,
  network: null,
  roadGroups: [],
  baseCanvas: null,
  baseKey: "",
  view: { centerLon: 137.29116347169855, centerLat: 36.6871115892199, scale: 6000 },
  mode: "browse",
  polygons: [],
  draftRing: null,
  pathPolygons: [],
  dragging: null,
  pointerDown: null,
  mouse: null,
  frame: null,
};

export const editorState = {
  validatedConfig: null,
  draft: null,
  dirty: false,
  presetName: "__active__",
};
