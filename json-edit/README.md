# Toyama workplace → store → home 実験フォルダ

このフォルダで完結する、店舗影響評価用のシナリオ生成ツールです。スケールを落としても渋滞が薄まらないよう、シミュレーター本体に車両重み (`vehicleWeight`) と道路別渋滞集計を追加しています（`json-edit/` の外にある変更はこの2点とUIのパス対応のみです）。

## モデル

e-Statの500mメッシュから、次の2種類のトリップを作ります。

1. **就業地 → 店舗 → 自宅**
   - 経済センサス従業者メッシュを就業地にする
   - 自宅メッシュは夜間人口メッシュの人口比例で合成 assigned
2. **自宅 → 店舗 → 自宅**
   - 既定では非従業者（人口 − 従業者）を対象
   - `--home-population all` で全住民に変更可能

### 商圏・対象者・来店率・車来店率

`stores.json` で次を設定します。

- `trade_area`: 円（`type: "radius"`, `center_lat`, `center_lon`, `radius_km`）または GeoJSON の `Polygon` / `MultiPolygon`（Feature / FeatureCollection、`path` で外部GeoJSONファイル指定も可）。ポリゴン商圏はメッシュとの重なり面積で人口・従業者・年齢性別人口を按分します。円商圏は従来どおりメッシュ中心が円内にあるものを対象にします
- `audience`: 条件オブジェクト、または条件の配列（複数条件は **OR**）。各条件は `age_min`, `age_max`, `sex` (`all` / `male` / `female`), `daily_visit_rate`（0〜1）。UIの「＋ 条件を追加」で複数条件を設定できます
  - 年齢・性別は令和2年国勢調査500mメッシュの5歳階級・男女別人口（e-Stat `T001173`）を使います
  - 複数条件はORで判定し、重複して一致した人は最も高い `daily_visit_rate` を使います
  - `daily_visit_rate` は対象人口のうち1日に対象店舗カテゴリを利用する割合です。Huffの店舗選択シェアとは別に掛けます
  - 従業者には500mメッシュの年齢・性別内訳がないため、商圏内の対象人口比率と平均来店率を従業者数に掛けた推計値を使います
- `mode.car_share`: 対象店舗来店者のうち車で来る割合（0〜1）。車来店分だけをMoveetの車両トリップにします

```json
"trade_area": {
  "type": "MultiPolygon",
  "coordinates": [[[[137.27, 36.67], [137.31, 36.67], [137.31, 36.71], [137.27, 36.71], [137.27, 36.67]]]]
},
"audience": [
  { "age_min": 20, "age_max": 34, "sex": "female", "daily_visit_rate": 0.1 },
  { "age_min": 50, "age_max": 64, "sex": "male", "daily_visit_rate": 0.05 }
],
"mode": { "car_share": 0.7 }
```

旧形式の単一オブジェクト（`"audience": { ... }`）も引き続き読み込めます。

ランチャーページには **「商圏内 条件適合人口」**（商圏内総人口、条件適合率、年齢・性別、日次来店率つき）を表示します。

### 競合店舗と店舗選択シェア

`stores.json` の対象店舗・競合店舗・魅力度から、各自宅メッシュの対象店舗選択確率をHuffモデルで計算します。

```text
P(home) = w_target / (w_target + Σ w_competitor)
w = attractiveness × exp(-beta × distance_km)
```

- 距離減衰 `beta` は既定 `0.5 /km`（`stores.json`、設定エディタ、または `--beta` で変更）
- 就業地→店舗→自宅の寄り道係数は、道路ネットワーク（`toyama-5km/network.geojson`）の最短旅行時間から計算します。`stores.json` の `huff.detour_gamma_per_min`（既定 `0.05 /分`、CLI `--detour-gamma`）で、
  `exp(-gamma × max(0, t(home→store) + t(store→work) − t(home→work)))`
  を対象店舗・全競合店舗の重みに掛けます。自宅往復トリップには寄り道係数を掛けません
- 道路ネットワークの旅行時間はOSMの `maxspeed`、未設定時は道路種別ごとの自由流速度（幹線60km/h、主要50km/h、一般道30km/hなど）で推定します。`--no-road-detour` で従来の自宅メッシュ基準Huffシェアに戻せます
- 競合店舗を追加・削除・魅力度変更すると、生成されるトリップ数と空間分布が変わります。設定エディタでの変更は、保存前でもフローティングウィンドウの「対象店舗 来店換算」に即時反映されます
- 対象店舗を選んだトリップだけをシナリオにします（競合店舗を選んだ人は生成しません）
- 既定の競合店舗は `toyama-5km` マップ内のOSM `shop=supermarket` を仮置きしています。実データに置き換える場合は `stores.json` を編集してください
- 年齢・性別で絞る場合、e-Statの `T001173`（5歳階級・男女別人口）を自動ダウンロードして `.cache/` に保存します

### 通勤ODによる就業地メッシュ推定

就業地は商圏ポリゴンで絞らず、e-Statの市区町村間通勤ODと500mメッシュの従業者・居住人口から推定します（既定で有効）。

- 市区町村OD: `json-edit/od/toyama-2020-od.csv`（令和2年国勢調査 従業地・通学地集計 表3、富山県常住・総数）
- メッシュ→市区町村: `json-edit/od/toyama-2020-mesh-municipality.csv`（国土数値情報 N03-2020 富山県）
- 居住側按分: 市区町村内の居住メッシュへ夜間人口・対象人口比例で配分
- 従業側按分: 従業地市区町村内の従業者メッシュ（T001163）へ従業者数比例で配分
- `自宅で従業` は通勤トリップから除外
- 就業地メッシュは `apps/simulator/data/maps/toyama-5km/meta.json` の bbox 内をルーティング可能として扱い、bbox外・富山県外の通勤者は `outsideMap` / `outsideToyama` として集計・除外
- 結果は `summary.json` の `commuteOd` と `meta.md` に記録

データの出典・加工方法は `json-edit/od/README.md` を参照してください。従来のHamilton按分に戻す場合は `--no-commute-od` を付けます。

## 使い方

ポリゴンの面積計算にはShapelyを使用します。APIが起動するPython環境（`PYTHON` 環境変数で指定可）にもインストールしてください。

```bash
python -m pip install -r json-edit/requirements.txt
```

### ポリゴンの面積按分

`採用人数 = メッシュの人数 × (商圏との重なり面積 / メッシュ全体の面積)`

- メッシュ内は一様な人口密度・従業者密度と仮定します。中心が商圏外でも、面積が重なれば採用します。
- 500mメッシュの実際の角度幅（緯度15秒・経度22.5秒）で境界を復元し、球面上の面積比を使います。単純な正方形500m四方や緯度経度の平方度による計算ではありません。地球楕円体との差は近似です。
- 穴は除外し、一つのMultiPolygon内で重なる領域は一度だけ数えます。自己交差など不正なポリゴンはエラーにします。日付変更線をまたぐ形状は対象外です。
- 集計途中は小数のまま保持し、表示・出力および模擬車両への割当時に既存の丸めを行います。Huffの距離と生成トリップの位置はメッシュ中心を代表点として維持します。
- 人口プレビューとシナリオ生成で同じ按分を使います。ただしUIのポリゴン別ウィンドウの合計は各領域の単純合計のため、別ウィンドウ同士の重複人口は含まれます。
- 変更前に作成したシナリオ・サマリーは自動では書き換わりません。「保存して生成」で再生成すると反映されます。

```bash
# 初回は e-Stat からデータを自動ダウンロード（.cache/ に保存）
python json-edit/generate.py

# 競合設定・beta・対象範囲などを変えて再生成
python json-edit/generate.py --beta 0.8
python json-edit/generate.py --stores json-edit/stores.json
python json-edit/generate.py --stores json-edit/configs/設定名.json
python json-edit/generate.py --home-population all
python json-edit/generate.py --no-commute-od  # 従来のHamilton按分
python json-edit/generate.py --detour-gamma 0.1 --network apps/simulator/data/maps/toyama-5km/network.geojson
python json-edit/generate.py --no-road-detour  # 寄り道係数なし（自宅メッシュ基準Huff）
```

スケールは `stores.json` の `"scale"` で変更できます（現在の既定は **1:10**）。CLIの `--scale 100` などで一時的に上書きも可能です。生成シナリオには `"trafficModel": "realistic"` と `"vehicleWeight": <scale>` が入ります。

### スケールと車両重み

1:10 で車両数を1/10に減らすと、そのままでは渋滞がほとんど起きません。そこでMoveet本体の交通モデルで、1台の模擬車両を `vehicleWeight` 台分として扱うようにしました。

- 現実的な交通モデル (`realistic`): 車長・車間・車頭時間を `vehicleWeight` 倍にし、信号の青時間も1台あたり `2秒 × vehicleWeight` を消費するよう調整（青時間の余りは次周期に繰り越し）。信号キュー・停止回数・遅延秒数・最大キューは `vehicleWeight` 倍で集計
- 簡易モデル (`simple`): 道路混雑度の占有率を `vehicleWeight` 倍
- 車両重みはシナリオの `vehicleWeight` から開始時に自動適用され、次のシナリオ開始時には未指定なら 1 に戻ります
- 道路別の走行速度・遅延は `vehicleWeight` を掛けた「実車両換算」で集計するため、絶対値もスケール間で比較しやすくなります

主なオプションは `python json-edit/generate.py --help` を参照。

## ブラウザで開く

UI devサーバー起動中に次を開きます。

**http://localhost:5012/json-edit/**

生成サマリー・競合店舗・設定エディタ・実行ボタン（読込 / Live開始 / 3600×で16:00まで早送り / Repeatable実行）を表示します。

### 設定エディタ

ランチャーページの「設定エディタ（json-edit/stores.json）」で、地図を見ながら以下を編集できます。

フロントエンドは `json-edit/web/index.html`（マークアップ）、`styles.css`、`js/main.js`（`editor.js`・`map` 相当の編集機能）、`js/geometry.js`、`js/api.js`、`js/summary.js`、`js/runner.js` に分離されています。`generate.py` の公開処理は `web/` 配下のHTML・CSS・JSをまとめて `apps/ui/public/json-edit/` へコピーし、`data/` や無関係なファイルは削除しません。

- 対象店舗: 赤いマーカーをドラッグ、または「対象店舗を置く」を選んで地図をクリック
- 競合店舗: 紫のマーカーをドラッグ、または「競合店を追加」を選んで地図をクリック。フォームからも緯度経度・店舗名・魅力度を編集可能
- 商圏（円）: 中心は対象店舗に追従（チェックで切替可）、水色の半径ハンドルをドラッグして半径を変更
- 商圏（ポリゴン / MultiPolygon）: 「ポリゴンを描く」で地図をクリックして頂点を追加し、最初の点クリック / 「ポリゴンを閉じる」 / ダブルクリックで確定。頂点はドラッグで移動、ポリゴンは内側をドラッグで全体移動、辺をダブルクリックで頂点追加、頂点を右クリックで削除。複数ポリゴン対応。「1点戻す」「最後のポリゴンを削除」「全削除」も利用可能
- 商圏（GeoJSONファイル）: `stores.json` からの相対パスを指定して「地図に表示」
- 対象年齢・性別・1日利用割合: 複数条件を追加・削除でき、ORで判定。条件ごとに年齢範囲・性別・日次来店率を設定（重複一致は最大の来店率）。車来店率は全体設定
- 競合店舗・店舗選択: 競合店舗の追加・削除・店舗名・緯度経度・魅力度、対象店舗の魅力度、距離減衰 Huff beta を編集可能。編集内容は保存前にフローティングウィンドウへ即時反映
- スケール、除外メッシュ

地図はドラッグで移動、ホイールでズーム、「商圏を表示」で商圏にフィットします。道路ネットワークはシミュレーターの `toyama-5km` 地図を表示します。

地図上には **ポリゴンごとのフローティングウィンドウ** で条件適合人口を表示します（円は1ウィンドウ、MultiPolygonは各ポリゴンに1つ）。ウィンドウはドラッグで移動でき、右上の「−」で最小化してタイトルバーだけの表示にできます（「＋」で元に戻す）。地図ツールバーの「全件表示」で最小化したウィンドウもすべて元に戻せます。「詳細表示」をオンにすると各ウィンドウに **条件ごとの人数・日次来店換算人数・対象店舗来店換算人数** を表示します（条件間の重複は除かない各条件ごとの人数）。地図下の凡例には合計人数・日次来店換算・対象店舗来店換算・合計総人口・割合を表示します。

各ウィンドウには **「対象店舗 来店換算」** として、Huffモデルの対象店舗選択シェアを掛けた対象店舗への日次来店者数（車来店率を掛ける前）と、日次来店者数で重み付けしたHuff平均シェア・beta・競合店舗数を表示します。競合店舗の追加・削除・位置・魅力度、対象店舗の魅力度、Huff betaを編集すると、保存前でもこの値と各ウィンドウ・合計へ即時反映されます（`POST /json-edit/api/population` が対象店舗・競合店舗・betaを都度受け取ってメッシュごとにHuffシェアを再計算）。

円・ポリゴンを描く／動かす／頂点を編集する、年齢・性別・競合店舗・Huff betaを変えると自動で再計算され、各ウィンドウに条件適合人口・総人口・割合・対象メッシュ数・対象店舗来店換算を表示します（e-Statメッシュをサーバー側で集計）。

「元に戻す」「やり直す」で編集履歴をUndo/Redoできます（`Ctrl+Z` / `Ctrl+Shift+Z`、直近50操作、地図のパン・ズームは対象外）。「保存のみ」で保存先ファイルに保存、「保存して生成」で保存後に `generate.py` を実行し、サマリー・シナリオ・公開用ファイルを更新します。生成ログはページ下部のログ欄に表示されます。

#### 複数設定の保存（プリセット）

設定エディタ上部の「設定ファイル（保存先）」と「新規プリセット名」で、`stores.json` とは別に複数の設定JSONを `json-edit/configs/<名前>.json` として保存できます。

- 「名前を付けて保存」: 現在のエディタ内容を新しいプリセットとして保存（同名があれば上書き確認）
- 保存先セレクトでプリセットを選択して「選択を読込」: その設定をエディタへ読み込み
- プリセット選択中の「保存のみ」: そのプリセットファイルへ上書き保存
- プリセット選択中の「保存して生成」: プリセットへ保存し、内容を `stores.json` に反映してから `generate.py` を実行（生成に使う現在設定を切り替える）
- 「プリセットを削除」: 選択中のプリセットを削除（`stores.json` 自体は削除不可）
- `stores.json` は従来どおり生成・人口計算の既定設定として使われます。CLIから直接使う場合は `python json-edit/generate.py --stores json-edit/configs/<名前>.json` も可能です

エディタ用のdevサーバーAPI（UIのVite devサーバー内のみ）:

- `GET /json-edit/api/config` — stores.json を読む
- `PUT /json-edit/api/config` — stores.json を書く
- `GET /json-edit/api/configs` — 保存済みプリセット一覧を取得
- `GET /json-edit/api/configs/<名前>` — プリセットを読む
- `PUT /json-edit/api/configs/<名前>` — プリセットを保存（上書き可）、`POST /json-edit/api/configs` に `{ name, config }` でも保存可
- `DELETE /json-edit/api/configs/<名前>` — プリセットを削除
- `POST /json-edit/api/generate` — `generate.py` を実行する（同時実行時は409を返し、タイムアウト・出力上限あり）。任意でJSON本文 `{ "stores": "json-edit/stores.json", "config": {...} }` を渡すと設定を一時スナップショットに固定して実行する。API実装は `apps/ui/server/json-edit-api.ts` に分離
- `POST /json-edit/api/population` — 商圏・OR条件・対象店舗・競合店舗・Huff betaから商圏内人口と対象店舗来店換算を計算する（並列数制限キュー・タイムアウト・出力上限あり）

人口計算は既定で2並列です。キュー待ちとPython実行にはそれぞれ30秒の上限があり、切断された待機リクエストはキューから除きます。ブラウザ側にも1リクエスト65秒の上限があります。同じ条件でのパン・ズーム・再描画は計算を中断しません。条件変更では古い計算を中断し、失敗時は全ポリゴンの応答が揃ってから1回だけ自動再試行します。再試行も失敗した場合は「計算失敗」と表示します。

テスト（標準ライブラリのみ）:

```bash
python -m unittest discover -s json-edit/tests -p "test_*.py"
node --test json-edit/tests/js/history.test.mjs json-edit/tests/js/contract.test.mjs json-edit/tests/js/geometry.test.mjs json-edit/tests/js/runner.test.mjs json-edit/tests/js/summary.test.mjs
node json-edit/tests/e2e/browser-smoke.mjs
npm run test:api -w @moveet/ui
```

HTML・CSS・JSを更新した後は `generate.py` を実行して公開物を更新します。新規ファイルを `apps/ui/public/json-edit/` に追加した直後は、Vite devサーバーのpublicディレクトリ一覧が更新されるまで再起動が必要な場合があります。
`generate.py` は既定で以下へ静的ページとデータをコピーします（`--no-publish` で無効化）。

- `json-edit/web/` 配下のHTML・CSS・JS（原本）
- `apps/ui/public/json-edit/`（公開用コピー。`data/` と無関係なファイルは削除しない）

なお `/json-edit/` のパスをそのまま開けるよう、`apps/ui/vite.config.ts` から
`apps/ui/server/json-edit-api.ts` のdev用プラグインを登録しています（シミュレーター本体には変更なし）。

## 出力

`json-edit/out/` に出力します。

- `toyama-work-store-home.json` — Moveetシナリオ
- `toyama-work-store-home-trips.csv` — 生成した全トリップ（就業地・自宅・時間・車両ID）
- `toyama-work-store-home-shares.csv` — メッシュ別の総人口・条件適合人口・対象店舗シェア・潜在/採用来店数・車トリップ数
- `toyama-work-store-home-summary.json` — ランチャー用サマリー
- `toyama-work-store-home.meta.md` — 入力、競合設定、シェア、仮定、実行結果

### ヘッドレス実行と道路別渋滞レポート

シナリオ完了時に、走行した道路ごとの渋滞（平均速度、自由流速度比、渋滞レベル、遅延秒数、渋滞レベル別滞在時間）と、**渋滞の長さ（km）**を集計します。

- 渋滞の長さ: 走行中に観測した道路区間（上下線をまとめた物理延長）を、区間ごとの通算速度比でレベル分けし、その延長を集計します
  - `metrics.traffic.congestedLengthKm`: `heavy` + `jammed` の区間延長（km）。これが「渋滞の長さ」
  - `metrics.traffic.delayedLengthKm`: `slow` + `heavy` + `jammed` の区間延長（km、やや混雑以上）
  - `metrics.traffic.roadLengthByLevelKm`: `total` / `free` / `slow` / `heavy` / `jammed` / `unrated` 別の延長（km）
  - 通過した模擬車両が `metrics.traffic.minSegmentVehicles`（5台）未満の区間は、レベルを判定せず `unrated` に計上します。1〜数台の右左折や発進を渋滞と数えないためです
  - 各道路行の `lengthKm`（観測した物理延長）と `congestedLengthKm`（そのうち `heavy` + `jammed` の延長）も出力します
- 時間帯別の渋滞の長さ: `metrics.traffic.congestionTimeline`。15分ごとに各区間のレベルを判定し直すため、通算の平均では消える短時間の渋滞も分かります
  - `intervals[]`: 区切りごとの `congestedLengthKm`（`heavy` + `jammed`）/ `delayedLengthKm`（`slow` 以上）/ `ratedLengthKm`（その15分に5台以上通った区間）/ `observedLengthKm`（1台以上通った区間）。`startSeconds` / `endSeconds` はシナリオ開始からの秒数
  - `peak`: 渋滞の長さが最大の区切り（同じ長さなら最初のもの、渋滞がなければ `null`）
  - `meanCongestedLengthKm`: 渋滞のない時間も含めた時間平均
- 標準出力: 渋滞の長さ、ピークと時間平均、遅延の大きい道路トップ10
- `--report <path>`: 全道路を含むJSONレポート（`metrics.traffic.roads` と上記の長さ集計）
- `--markdown <path>`: トップ20と、時間帯別の渋滞の長さのMarkdown表
- `--road-csv <path>`: 全道路のCSV（`rank,name,street_id,highway,level,...,length_km,congested_length_km,...`）

```bash
# Node.js 26
IDLE_VEHICLES=hold npm run scenario -w @moveet/simulator -- \
  "$PWD/json-edit/out/toyama-work-store-home.json" \
  --network data/maps/toyama-5km/network.geojson --vehicles 0 --seed 1 \
  --report /tmp/toyama-report.json \
  --markdown /tmp/toyama-report.md \
  --road-csv /tmp/toyama-roads.csv
```

道路は、名前がある道路は名前で、名前がないOSM wayは way id で集計します。レベルは自由流速度に対する平均速度比で `free` (>=0.67) / `slow` (>=0.5) / `heavy` (>=0.3) / `jammed` (<0.3) です。通常の赤信号待ちは「渋滞」に数えず、信号1周期を超えて抜けない待ちや渋滞列だけを対象にしています。

道路別の主な指標:

- `delaySeconds`: 路線全体の遅延合計（実車両換算の車両秒、`delaySeconds = vehicleSeconds - 自由流で同じ距離を走る時間`）
- `meanDelaySeconds`: その路線を利用した1台あたりの平均遅延（秒/台 = `delaySeconds / vehicles`）
- `meanTravelSeconds` / `meanFreeFlowSeconds`: 1台あたりの平均通過時間と自由流換算時間（秒）
- `travelTimeRatio`: 通過時間の倍率（`meanTravelSeconds / meanFreeFlowSeconds`、1が自由流）
- `delaySecondsPerKm`: 1kmあたりの平均遅延（秒/km = `delaySeconds / distanceKm`）
- `meanDelayKm`: 平均遅延時間を自由流速度で走った場合の距離換算（km/台 = `meanDelaySeconds × 自由流速度`）
- `lengthKm`: 観測した道路区間の物理延長（km、上下線をまとめて1回）
- `congestedLengthKm`: そのうち区間レベルが `heavy` または `jammed` の延長（km）
- 通過時間（分/km）= `60 / meanSpeedKph`

画面表示:

- ランチャーページ `http://localhost:5012/json-edit/` の「実行結果: 渋滞した道路」に、完了した実行の**渋滞延長（km）**・ピークと時間帯別の推移・やや混雑以上・レベル別延長と、上位20路線を「平均遅延（秒/台）・通過時間（分/km）・自由流（分/km）・遅延距離（km/台）・延長・渋滞延長」で表示
- Moveet UIの Scenarios パネル（Repeatable実行結果・Live実行完了時）と Runs 詳細・比較画面にも渋滞延長と上位10路線を表示
- 「最新の結果を表示」ボタンで直近の実行結果を再表示可能

UIのScenario一覧に出す場合は、生成したJSONを `apps/simulator/data/scenarios/` にコピーして再読み込みしてください（完全に分離したままCLIで回すこともできます）。

## 前提・注意

- 従業者と自宅の対応はe-Statのこの2表には存在しないため、夜間人口比例で**合成**しています
- 従業者の店舗選択シェアは、割り当てた**自宅メッシュ**の競合環境で計算しています
- 車両は1トリップ1台です。`IDLE_VEHICLES=hold` で帰宅後に自宅で停止します。1:10では1台を10台分の `vehicleWeight` として交通モデルに渡します
- 車両重みは連続量の需要倍率ではなく離散的な模擬車両で近似するため、1:10と1:20でも数値は完全一致しません（渋滞する道路の顔ぶれ・順位は概ね揃います）。1:10を目安として使ってください
- 店舗滞在60秒、自宅到着後は1秒のウェイトで停止
- MoveetのJobsは作成しないため、Jobsパネルには出ません（dispatchウェイポイントとして表現）
