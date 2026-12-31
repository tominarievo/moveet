import { useCallback, useSyncExternalStore } from "react";

export type Locale = "en" | "ja";

export type TFunction = (message: string, vars?: Record<string, string | number>) => string;

const STORAGE_KEY = "moveet.locale";

/** Japanese messages keyed by the original English UI string. */
export const jaMessages: Record<string, string> = {
  // Dock / sections
  Fleet: "車両",
  Monitor: "監視",
  Session: "セッション",
  Settings: "設定",
  Inspect: "詳細",
  List: "一覧",
  Groups: "グループ",
  Dispatch: "配車",
  Jobs: "ジョブ",
  Incidents: "インシデント",
  Events: "イベント",
  Analytics: "分析",
  Geofences: "ジオフェンス",
  "Heat zones": "ヒートゾーン",
  Conditions: "条件",
  Recordings: "録画",
  Scenarios: "シナリオ",
  Runs: "実行履歴",
  Maps: "マップ",
  "Start points": "開始地点",
  Source: "ソース",
  Sinks: "出力先",
  Realism: "リアリズム",
  Advanced: "詳細設定",
  Detail: "詳細",
  Tempo: "速度",
  "Close Tempo": "速度を閉じる",

  // Common actions
  Close: "閉じる",
  Save: "保存",
  Cancel: "キャンセル",
  Delete: "削除",
  Retry: "再試行",
  Back: "戻る",
  Start: "開始",
  Stop: "停止",
  Pause: "一時停止",
  Resume: "再開",
  Run: "実行",
  Edit: "編集",
  Create: "作成",
  Compare: "比較",
  Discard: "破棄",
  Apply: "適用",
  Reset: "リセット",
  Add: "追加",
  Remove: "削除",
  Search: "検索",
  Loading: "読み込み中",
  Language: "言語",
  "Language: {language}": "言語: {language}",
  "Most congested roads": "渋滞した道路",
  "Free flow": "円滑",
  Slow: "やや混雑",
  Heavy: "混雑",
  Jammed: "渋滞",
  Delay: "遅延",
  "Avg delay {value} s/veh": "平均遅延 {value} 秒/台",
  "Travel {value} min/km": "通過 {value} 分/km",
  "Delay distance {value} km/veh": "遅延距離 {value} km/台",
  "Congested road length": "渋滞延長",
  "Congested {value} km (heavy+jammed)": "渋滞延長 {value} km（混雑＋渋滞）",
  "Slow or worse {value} km": "やや混雑以上 {value} km",
  "Observed road {total} km: free {free}, slow {slow}, heavy {heavy}, jammed {jammed}":
    "観測道路延長 {total} km（円滑 {free}・やや混雑 {slow}・混雑 {heavy}・渋滞 {jammed} km）",
  "Peak {value} km at {start}–{end} into the run · time average {mean} km":
    "ピーク {value} km（開始から {start}–{end}）・時間平均 {mean} km",
  "No congestion in any {minutes} min interval": "{minutes}分ごとの集計で渋滞なし",
  "Under {count} vehicles, not rated {value} km": "{count}台未満のため判定なし {value} km",

  // Dock controls
  "Collapse {section}": "{section}を閉じる",
  "{section}: {badge}": "{section}: {badge}",
  "{section} views": "{section}の表示",
  "{tab}: {badge}": "{tab}: {badge}",
  "New map action": "新しいマップ操作",
  New: "新規",
  "Pan off": "パン無効",
  "Pause simulation": "シミュレーションを一時停止",
  "Start simulation": "シミュレーションを開始",
  "Reset to the start": "開始状態にリセット",
  "Start recording": "録画を開始",
  "Stop recording": "録画を停止",
  "Recording {time}. Stop": "録画中 {time}。停止",
  "Tempo and time of day": "速度と時刻",
  "Tempo applies to the live simulation, not a replay":
    "速度はライブ実行にのみ適用されます（リプレイには無効）",
  "Running at {measured}: the simulator cannot keep up with {target}×":
    "{measured}で実行中: シミュレーターが{target}×に追いつけません",
  "Tempo {multiplier}×": "速度 {multiplier}×",
  "Tempo {multiplier}×, running at {measured}": "速度 {multiplier}×（実測 {measured}）",
  "of {target}×": "/ {target}×",
  "Simulation tempo": "シミュレーション速度",
  "Cannot keep up: running at {measured}×": "追いつけません: 実測 {measured}×",
  "Morning rush": "朝ラッシュ",
  "Evening rush": "夕ラッシュ",
  Night: "夜間",
  "Early morning": "早朝",
  Morning: "午前",
  Midday: "昼",
  Afternoon: "午後",
  Evening: "夕方",
  "real-time": "実時間",
  "1 sim-min per second": "1秒＝1分",
  "1 sim-hour per second": "1秒＝1時間",
  "{n} sim-hours per second": "1秒＝{n}時間",
  "{n} sim-mins per second": "1秒＝{n}分",
  "{multiplier}× speed": "{multiplier}× 速度",
  Replay: "リプレイ",
  "Pause replay": "リプレイを一時停止",
  "Resume replay": "リプレイを再開",
  "Replay position": "リプレイ位置",
  "Replay speed": "リプレイ速度",
  "Stop replay": "リプレイを停止",
  "Stop the replay and return to the live simulation": "リプレイを停止してライブ実行に戻る",
  "Confirm {label}": "{label}を確認",
  "Confirm discard": "破棄を確認",
  "Discard {what}?": "{what}を破棄しますか？",
  Keep: "保持",

  // Mode descriptors
  "Click vehicles": "車両をクリック",
  "selected · click the map for a stop": "{count}台選択 · 地図をクリックして停車地を追加",
  "{count} vehicle": "{count}台",
  "{count} vehicles": "{count}台",
  "{count} stop": "{count}停車地",
  "{count} stops": "{count}停車地",
  "{count} without a stop": "停車地なし {count}台",
  "{count} selected": "{count}台選択",
  "{count} selected vehicle": "{count}台選択",
  "{count} selected vehicles": "{count}台選択",
  "Select {count}": "{count}台を選択",
  "Retry failed": "失敗分を再試行",
  Done: "完了",
  Exit: "終了",
  Clear: "クリア",
  "Draw geofence": "ジオフェンスを描く",
  "{count} point": "{count}点",
  "{count} points": "{count}点",
  "Undo point": "点を元に戻す",
  "Finish geofence": "ジオフェンスを確定",
  "New job": "新規ジョブ",
  Pickup: "集荷",
  Dropoff: "配達",
  "Re-place pickup": "集荷地点を置き直す",
  "Draw heat zone": "ヒートゾーンを描く",
  "Drag to draw": "ドラッグして描画",
  "Edit heat zone": "ヒートゾーンを編集",
  "Place incident": "インシデントを配置",
  "Place {type}": "{type}を配置",
  "Pick scenario point": "シナリオ地点を選択",
  Relocate: "移動",
  "Add start point": "開始地点を追加",
  "Move start point": "開始地点を移動",
  "Set destination": "目的地を設定",
  "Pick a point": "地点を選択",
  "Click the map": "地図をクリック",
  "Dispatch vehicles": "車両を配車",
  "Pick vehicles, then place their stops": "車両を選んでから停車地を置きます",
  "Place a pickup and a dropoff": "集荷地点と配達地点を配置します",
  "Outline an area with enter and exit alerts": "出入りアラート付きのエリアを囲みます",
  "Drag around an area of higher demand": "需要の高いエリアをドラッグで囲みます",

  // Settings / language
  "No adapter configured": "アダプターが設定されていません",
  "Check again": "再確認",
  "Reading the adapter…": "アダプターを読み込み中…",
  Adapter: "アダプター",
  "No source connected": "ソース未接続",
  "Connect source": "ソースを接続",
  "Connecting…": "接続中…",
  "No active sinks": "有効な出力先なし",
  "No sinks": "出力先なし",
  "Device realism": "デバイスリアリズム",
  "The simulator runs on its own. An adapter brings in vehicles from another system and publishes their positions. Start one at":
    "シミュレーターは単独で動作します。アダプターを起動すると、別システムの車両を取り込んで位置を配信できます。起動先:",
  ", then check again.": "。その後、再確認してください。",

  // Scenario panel / runs
  "Orchestrate scripted simulation events.":
    "スクリプト化したシミュレーションイベントを実行します。",
  "{count} scenario available": "{count}件のシナリオ",
  "{count} scenarios available": "{count}件のシナリオ",
  "No scenarios": "シナリオなし",
  "New scenario": "新規シナリオ",
  "No scenarios found": "シナリオが見つかりません",
  "Make one with New scenario, or save a recording as one.":
    "「新規シナリオ」で作成するか、録画をシナリオとして保存してください。",
  "Reading scenarios…": "シナリオを読み込み中…",
  Available: "利用可能",
  "Event log": "イベントログ",
  Upcoming: "今後のイベント",
  "Scenario progress": "シナリオ進捗",
  "{done} / {total} events": "{done} / {total} イベント",
  "Repeatable run progress": "再現実行の進捗",
  "Cancel run": "実行をキャンセル",
  "Start scenario": "シナリオを開始",
  "Pause scenario": "シナリオを一時停止",
  "Resume scenario": "シナリオを再開",
  "Stop scenario": "シナリオを停止",
  "The simulation is stopped, so the scenario waits until you start it.":
    "シミュレーションが停止中です。開始するまでシナリオは待機します。",
  Reading: "読み込み中",
  Invalid: "無効",
  "Load scenario {file}": "シナリオ {file} を読み込む",
  "Edit scenario {file}": "シナリオ {file} を編集",
  "Scenario draft": "シナリオの下書き",
  "Draft with unsaved changes": "未保存の変更あり",
  "Open in the editor": "エディタで開いています",
  "Discard changes": "変更を破棄",
  "Edit draft": "下書きを編集",
  "Kept under Runs, to compare with another.": "Runsに保存され、別の実行と比較できます。",
  "{setup}. Kept under Runs, to compare with another.":
    "{setup}。Runsに保存され、別の実行と比較できます。",
  "The run could not finish: {error}": "実行を完了できませんでした: {error}",
  "Could not load the {what}: the simulator does not answer. This loads by itself once it is back.":
    "{what}を読み込めません: シミュレーターが応答しません。復帰すると自動的に読み込みます。",
  "Could not load the {what}: {error}": "{what}を読み込めません: {error}",

  // Start form
  "Start options": "開始オプション",
  "Kind of run": "実行方法",
  Live: "ライブ",
  Repeatable: "再現実行",
  "Plays on the map, among the vehicles and traffic already there. It is paced by real time, so two live runs never match exactly.":
    "現在の地図上で、既存の車両や交通の中で実行します。実時間で進むため、2回のライブ実行が完全に一致することはありません。",
  "Runs in the background on its own copy of the map, and leaves the live simulation alone. The same seed gives the same result.":
    "地図のコピー上でバックグラウンド実行し、ライブ状態には影響しません。同じシードなら同じ結果になります。",
  "Dispatch jobs by": "ジョブの配車方法",
  "The result repeats only if your dispatcher gives the same answers.":
    "外部ディスパッチャーが同じ回答を返す場合のみ結果が再現されます。",
  "As the scenario says ({strategy})": "シナリオの指定どおり（{strategy}）",
  "Vehicles at start": "開始時の車両数",
  "The fleet comes from the adapter, so its size is set there.":
    "車両はアダプターから供給されるため、台数はそちらで設定します。",
  "Starts over with a new fleet: vehicles, jobs and incidents on the map go.":
    "新しい車両で開始し直します。地図上の車両・ジョブ・インシデントは消えます。",
  "The scenario adds its own vehicles to these.": "シナリオが独自の車両をこれに追加します。",
  "Keep the {count} there are": "現在の{count}台を維持",
  "Leave as it is": "そのまま",
  "{preset}× until the run ends": "{preset}×（実行終了まで）",
  Seed: "シード",
  "Start repeatable run": "再現実行を開始",
  "Live run": "ライブ実行",

  // Scenario editor / runs
  "Run result": "実行結果",
  Result: "結果",
  expected: "期待値",
  actual: "実測",
  "so far": "現時点",
  "Last route search error: {error}": "最後の経路探索エラー: {error}",
  "Events that failed": "失敗したイベント",
  "Finished scenario runs and how they were graded.": "終了したシナリオ実行と、その採点結果です。",
  "No runs yet": "実行履歴はまだありません",
  "Start a scenario and its result is kept here.":
    "シナリオを開始すると、結果がここに保存されます。",
  "Tick two runs to compare them": "2件選択して比較",
  "{count} of 2": "{count} / 2",
  "Kept in memory: the last 50 runs, until the simulator restarts. Set":
    "メモリ保持: 直近50件（シミュレーター再起動まで）。永続化するには",
  "to keep them.": "を設定してください。",
  "In progress": "実行中",
  Passed: "合格",
  Failed: "不合格",
  "Not graded": "採点なし",
  Pending: "保留",
  Pass: "合格",
  Fail: "不合格",
  Skipped: "スキップ",
  Nearest: "最近傍",
  "Best ETA": "最短到着予測",
  Insertion: "挿入法",
  "External dispatcher": "外部ディスパッチャー",
  Manual: "手動",
  "no seed": "シードなし",
  "seed {seed}": "シード {seed}",
  "{strategy} by default": "{strategy}（既定）",
  "{count} vehicle at start": "開始時 {count}台",
  "{count} vehicles at start": "開始時 {count}台",
  "This scenario has no assertions, so its runs are not graded.":
    "このシナリオにはアサーションがないため採点されません。",
  "Stopped before the end, so it was not graded.": "途中で停止したため採点されませんでした。",
  "Values so far. Assertions are judged when the run ends.":
    "現時点の値です。アサーションは実行終了時に判定されます。",
  "{passed} of {total} assertion held": "{total}件中{passed}件のアサーション合格",
  "{passed} of {total} assertions held": "{total}件中{passed}件のアサーション合格",
  "{count} event failed to run": "{count}件のイベント実行失敗",
  "{count} events failed to run": "{count}件のイベント実行失敗",
  "{count} route search failed": "{count}件の経路探索失敗",
  "{count} route searches failed": "{count}件の経路探索失敗",
  'Save or discard the draft of "{name}" first':
    "先に「{name}」の下書きを保存または破棄してください",
  "Could not read {file}": "{file}を読み込めませんでした",
  "{file} is not laid out like a scenario": "{file}はシナリオ形式ではありません",
  "no assertions": "アサーションなし",
  "{scenario}, seed {seed}": "{scenario}、シード {seed}",
  running: "実行中",
  paused: "一時停止中",
  idle: "待機中",
  Assertions: "アサーション",
  "Could not save the scenario": "シナリオを保存できませんでした",
  "File name": "ファイル名",
  ". Save again to replace it, or choose another name.":
    "。もう一度保存すると置き換えます。別の名前にする場合は変更してください。",
  "Saving…": "保存中…",
  Replace: "置き換える",
  "Save recording {file} as a scenario": "録画 {file} をシナリオとして保存",
  "Save as scenario": "シナリオとして保存",
  "Keeps the trips and incidents of this recording as a timeline. Vehicles are not spawned: it drives those already there, by id.":
    "この録画の走行とインシデントをタイムラインとして保存します。車両は生成せず、既存の車両IDに対して実行します。",
  "Saved {file} with {count} event": "{file} を {count} イベントで保存しました",
  "Saved {file} with {count} events": "{file} を {count} イベントで保存しました",
  "Scenario name": "シナリオ名",
  "Description (optional)": "説明（任意）",

  // Map visibility / vehicle types / start hint
  "Layer visibility": "レイヤー表示",
  "Hide layer names": "レイヤー名を隠す",
  "Show layer names": "レイヤー名を表示",
  "Layers: hide names": "レイヤー: 名前を隠す",
  Layers: "レイヤー",
  Network: "道路網",
  "Traffic colours": "交通状況の色",
  Buildings: "建物",
  Signals: "信号",
  "Speed limits": "速度制限",
  POIs: "POI",
  Vehicles: "車両",
  Trails: "走行軌跡",
  Density: "密度",
  Heatmap: "ヒートマップ",
  "No building data for this map": "このマップには建物データがありません",
  "Zoom out to see density": "ズームアウトすると密度表示になります",
  "Drawn as density. Zoom in to see each vehicle":
    "密度表示中です。ズームインすると各車両が表示されます",
  "No traffic signals on this map": "このマップには信号機がありません",
  "Signals need the realistic traffic model": "信号はリアリズム交通モデルでのみ動作します",
  "Density — needs {min}+ vehicles ({count} now)": "密度表示には{min}台以上必要（現在{count}台）",
  "Hide {label}": "{label}を非表示",
  "Show {label}": "{label}を表示",
  " (zoom 14+)": "（ズーム14以上）",
  " (zoom 12+)": "（ズーム12以上）",
  "Density on (press for off)": "密度表示オン（押すとオフ）",
  "Density off (press for automatic)": "密度表示オフ（押すと自動）",
  "Density on by itself (press for off)": "密度表示が自動でオン（押すとオフ）",
  "Density automatic (press for on)": "密度表示は自動（押すとオン）",
  "needs {min}+ vehicles, {count} now": "{min}台以上で有効（現在{count}台）",
  "Automatic: comes on where vehicles pile up on screen":
    "自動: 車両が画面に密集するとオンになります",
  "Trail length: {value} points": "走行軌跡の長さ: {value}ポイント",
  "Trail length": "走行軌跡の長さ",
  "Vehicle types": "車両種別",
  "Vehicle types: {count} hidden": "車両種別: {count}種別を非表示",
  "Vehicle types: all shown": "車両種別: すべて表示",
  "{count} vehicle types hidden": "{count}種別の車両を非表示",
  "Vehicle type filters": "車両種別フィルター",
  Car: "乗用車",
  Truck: "トラック",
  Motorcycle: "バイク",
  Ambulance: "救急車",
  Bus: "バス",
  "Simulation paused": "シミュレーション一時停止中",
  "Start it to get the vehicles moving.": "開始すると車両が動き出します。",
  "Starting…": "開始中…",
  Hide: "隠す",
  Dismiss: "閉じる",

  // Common counted nouns
  vehicle: "台",
  vehicles: "台",
  event: "件",
  events: "件",
  assertion: "件",
  assertions: "件",
  scenario: "件",
  scenarios: "件",
  job: "件",
  jobs: "件",
  "live job": "件の実行中ジョブ",
  "live jobs": "件の実行中ジョブ",
  "active sink": "件の有効な出力先",
  "active sinks": "件の有効な出力先",
  source: "ソース",
  sources: "ソース",
  condition: "条件",
  conditions: "条件",
  fleet: "フリート",
  fleets: "フリート",
  "fleet group": "フリートグループ",
  "fleet groups": "フリートグループ",
  point: "点",
  points: "点",
  geofence: "ジオフェンス",
  geofences: "ジオフェンス",
  "heat zone": "ヒートゾーン",
  "heat zones": "ヒートゾーン",
  incident: "インシデント",
  incidents: "インシデント",
  "open incident": "件の未解決インシデント",
  "open incidents": "件の未解決インシデント",
  "active disruption": "件の障害",
  "active disruptions": "件の障害",
  device: "台のデバイス",
  devices: "台のデバイス",
  "misbehaving device": "台の異常デバイス",
  "misbehaving devices": "台の異常デバイス",
  map: "件のマップ",
  maps: "件のマップ",
  sample: "サンプル",
  samples: "サンプル",
  step: "ステップ",
  steps: "ステップ",
  recording: "録画",
  recordings: "録画",
  capture: "キャプチャ",
  captures: "キャプチャ",
  "start point": "開始地点",
  "start points": "開始地点",

  // Search / common panel chrome
  "Search vehicles, roads and places…": "車両・道路・場所を検索…",
  "Search results": "検索結果",
  Roads: "道路",
  Places: "場所",
  "No matches": "一致なし",
  "Clear search": "検索をクリア",
  "Search vehicles…": "車両を検索…",
  "Search vehicles": "車両を検索",
  "No vehicles": "車両なし",
  'No vehicles match "{filter}"': "「{filter}」に一致する車両なし",
  Unit: "車両",
  Status: "状態",
  Route: "経路",
  "No route": "経路なし",
  Dispatched: "配車済み",
  "speed unknown": "速度不明",
  "No IDs": "IDなし",
  "Reading runs…": "実行履歴を読み込み中…",
  "Could not read the run": "実行を読み込めませんでした",
  "All runs": "すべての実行",
  "Delete for good": "完全に削除",
  "Delete run": "実行を削除",
  Metrics: "メトリクス",
  Same: "同じ",
  Changed: "変化",
  Fixed: "改善",
  Broke: "悪化",
  "Only in B": "Bのみ",
  "Only in A": "Aのみ",
  "Only differences": "差分のみ",
  "No differences.": "差分なし。",
  "Neither run has assertions.": "どちらの実行にもアサーションはありません。",
  "Assertions compared": "アサーション比較",
  "No trajectories": "軌跡なし",
  "Loading…": "読み込み中…",
};

const dictionaries: Record<Locale, Record<string, string>> = {
  en: {},
  ja: jaMessages,
};

function readSavedLocale(): Locale | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === "ja" || saved === "en" ? saved : null;
  } catch {
    return null;
  }
}

function detectLocale(): Locale {
  const saved = readSavedLocale();
  if (saved) return saved;
  // Personal-use build: Japanese by default, unless the user chose English.
  // Tests keep English so their existing string assertions stay meaningful.
  if (import.meta.env.MODE === "test") return "en";
  return "ja";
}

let currentLocale: Locale = detectLocale();
const listeners = new Set<() => void>();

function applyDocumentLang(locale: Locale): void {
  if (typeof document !== "undefined") document.documentElement.lang = locale;
}

applyDocumentLang(currentLocale);

export function getLocale(): Locale {
  return currentLocale;
}

export function setLocale(locale: Locale): void {
  if (locale === currentLocale) return;
  currentLocale = locale;
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // Private mode or a test environment without storage: keep the in-memory choice.
  }
  applyDocumentLang(locale);
  for (const listener of listeners) listener();
  // Reload so module-level labels and cached dictionaries pick up the new
  // language. Tests do not run this (their environment mode is "test").
  if (typeof window !== "undefined" && import.meta.env.MODE !== "test") {
    window.location.reload();
  }
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, getLocale, getLocale);
}

export function translate(
  locale: Locale,
  message: string,
  vars?: Record<string, string | number>
): string {
  let text = locale === "en" ? message : (dictionaries[locale][message] ?? message);
  if (vars) {
    text = text.replace(/\{(\w+)\}/g, (match, key: string) =>
      vars[key] === undefined ? match : String(vars[key])
    );
  }
  return text;
}

/** Non-hook translator for helpers, toasts and other module-level code. */
export function t(message: string, vars?: Record<string, string | number>): string {
  return translate(currentLocale, message, vars);
}

/** Component translator; re-renders when the user changes language. */
export function useT(): TFunction {
  const locale = useLocale();
  return useCallback(
    (message: string, vars?: Record<string, string | number>) => translate(locale, message, vars),
    [locale]
  );
}

export function LanguageSelect({ className }: { className?: string }) {
  const locale = useLocale();
  return (
    <label className={className ?? "flex items-center gap-2 text-meta text-muted-foreground"}>
      <span>{translate(locale, "Language")}</span>
      <select
        aria-label={translate(locale, "Language")}
        value={locale}
        onChange={(event) => setLocale(event.target.value === "ja" ? "ja" : "en")}
        className="h-7 rounded-md border border-input bg-field px-2 text-meta text-foreground focus-ring"
      >
        <option value="ja">日本語</option>
        <option value="en">English</option>
      </select>
    </label>
  );
}
