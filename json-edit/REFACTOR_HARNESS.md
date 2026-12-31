# json-edit リファクタリング作業ハーネス

作成日: 2026-12-30（JST）  
対象: 設定エディタ、Python生成器、人口計算ヘルパー、Vite内のローカルAPI  
状態: 計画済み。実装・特性テスト・基準点保存は未実施。

## 1. 目的と使い方

既存の計算結果・CLI・API・編集操作を維持しながら、計算、入出力、画面状態の責務を分離する。ファイルを短くすることではなく、変更範囲と回帰を確認できる構造にすることを目的とする。

実装担当者は各セッションの開始時に本書と末尾の作業記録を読み、現状の差分を確認する。一度に一つの変更単位を進め、検証結果と次の作業を記録する。本書のチェック欄は証拠が揃った時点で更新する。

本書は実行手順と判定基準であり、テストコードそのものではない。記載した予定コマンドを、実装済み・実行済みと扱わない。リポジトリの指示と利用者の最新の依頼を優先する。本書だけを根拠にコミット、外部公開、実データの上書きを行わない。

## 2. 対象と境界

主な対象:

- `json-edit/generate.py`
- `json-edit/mesh_population.py`
- `json-edit/web/`
- `json-edit/README.md`
- `apps/ui/vite.config.ts` の json-edit 用プラグイン
- 新設する共通モジュール、テスト、fixture、テスト設定
- `apps/ui/public/json-edit/` への公開処理
- 必要なテストスクリプトとCI設定

シミュレーター本体の交通モデル、車両重み、既存UI全体の改修は対象外。連携契約は検証するが、関連があるだけで既存の変更を書き換えない。React移行、全面TypeScript化、常駐Pythonサービス、性能キャッシュは別途必要性が確認されるまで実施しない。

調査時点では `json-edit/` と公開用コピーがGit未追跡で、Vite設定やシミュレーターには既存の未コミット変更がある。開始時に再確認する。HEADだけでは現在の機能を復元できない。

## 3. 作業ルール

1. 「機械的な移動」「内部の共通化」「外部動作の変更」を別の変更単位にする。
2. 着手対象の現状をテストで捕捉してから変更する。全テストを先に完成させる必要はない。
3. 既知の問題は再現例と期待仕様を分けて記録する。不具合の現状値を恒久仕様にしない。
4. goldenは変更前の実装から作成し、入力・実行環境・コマンドを残す。失敗を消すためだけに更新しない。
5. テストは一時ディレクトリを使用し、利用中の `stores.json`、プリセット、`out/`、公開用データを更新しない。
6. 通常の自動テストでは外部通信と実シミュレーターへの状態変更を禁止する。fixture不足はネット取得へフォールバックせず失敗させる。
7. 利用者の既存差分を削除・巻き戻ししない。問題が起きたら当該変更単位の自分の差分だけを対象にする。
8. 並列エージェント作業は本書では要求しない。依存する段階は順に進める。

## 4. 維持する契約

| 境界 | 分割中に維持するもの |
| --- | --- |
| 生成CLI | `python json-edit/generate.py`、既存引数、既定値、終了コード、出力ファイル名・形式 |
| 人口CLI | `python json-edit/mesh_population.py`、stdin入力、stdoutのJSON、異常時の応答 |
| 設定 | radius、Polygon、MultiPolygon、Feature、FeatureCollection、外部ファイル、旧形式、audienceの複数表現 |
| 計算 | OR重複時の最大来店率、Huff式、割当、抽出、丸め、乱数消費順序、メッシュ順序 |
| API | 既存パス、対応HTTPメソッド、応答形・ステータス、Python起動設定 |
| エディタ | 保存・読込・プリセット、未保存状態、Undo/Redo、地図操作、人口窓、実行操作 |
| 公開 | `/json-edit/`、`/json-edit/data/*`、生成物と静的アセットの参照関係 |

API一覧はREADMEだけでなく現実装から固定する。`POST /api/config` や名前付きプリセットへのPOSTなど、文書にない受理メソッドも確認する。dev用APIと静的配信の能力は分けて検証し、previewにAPIを新設する変更を混ぜない。

既定scaleと現在の設定値が異なること自体を不具合とみなさない。設定の未知フィールドについても、階層ごとの現状の保持・削除挙動を確認してからモデル化する。

## 5. 先に固定・整理する論点

| 論点 | 現状と対応方針 |
| --- | --- |
| Huff共通化 | `huff_share()` 自体は既に共用。設定検証と集計の組み立てを主な抽出対象とする |
| 相対GeoJSONパス | CLIは設定ファイルの親基準、人口ヘルパーはstores.json基準。プリセットのactiveへのコピーも含めて再現し、変更は別単位にする |
| ポリゴンの重複 | UIは領域別結果を加算し、Pythonの領域判定は和集合。重複領域の合計仕様を確定するまで単純な一致を要求しない |
| プレビューと生成 | 従業者推計、home_population、除外メッシュ、車来店率、抽出・丸めが異なる。共通中間値と最終トリップ数を分ける |
| 保存と生成 | 別HTTPリクエストなので、生成ロックだけでは他タブの保存割込みを防げない。後段で入力スナップショットに結び付ける |
| 同時書き込み | 同一Node内の同期書き込み交錯と、別プロセスの読取・失敗・更新消失を区別する。原子的置換だけで全競合が解決したとしない |
| 人口リクエスト | 古い応答の無視、無効入力への遷移、同条件での失敗後再試行を確認する。ブラウザabortと子プロセス停止は別に検証する |
| HTMLへの文字列挿入 | 店舗名・ログ等の表示を再現テストで確認し、局所修正として先行可能。呼出側の既存エスケープによる二重変換にも注意する |
| 共通キャッシュ | 初回取得時に複数Pythonが同じキャッシュへ書く可能性を検証する。生成の排他と人口処理の並列制限だけで解決したとしない |

## 6. 段階別チェックリスト

### P0: 基準点と最小特性テスト

- [x] 作業ツリーの変更一覧、対象ソース、関連差分を保存し、基準点の場所を記録する。
- [x] 未追跡ファイルを含む復元方法を確認する。実データ、キャッシュ、生成物の追跡方針を決める。
- [x] Python・Node・npmの実バージョンと利用するPythonコマンドを記録する。
- [x] 小さな人口・従業者・年齢性別のCP932 fixtureを用意する。
- [x] 現行生成器を固定seed・一時入力出力先で実行し、goldenを保存する。
- [x] 人口ヘルパーの成功・異常系、設定形式、主要計算の特性テストを追加する。
- [x] 保存・読込、Undo/Redo、プリセット、主要地図操作の基準を記録する。
- [x] HTML表示の問題など、先行修正する既知不具合を別変更として記録する。

完了条件: ネット接続や利用者の現用設定に依存せず基準値を再現でき、同一条件で再実行して一致する。テスト未発見・0件成功を合格としない。
### P1: APIの機械的分離

- [x] Viteのjson-edit処理を `apps/ui/server/json-edit-api.ts` に抽出する。
- [x] リポジトリルートの解決を明示し、ファイル移動で保存先・起動cwdが変わらないようにする。
- [x] Vite設定にはプラグイン登録を残し、無関係なプラグインを維持する。
- [x] 一時ディレクトリとプロセス起動の差し替えを可能にする最小限の境界を設ける。
- [x] APIのテストをNode環境で動かす。既存UIのjsdom用setupを不用意に流用しない。
- [x] 移動前後のAPI契約、UI型検査、ビルドを確認する。

完了条件: ルート・メソッド・応答・起動引数が変わらない。スキーマ厳格化やステータス統一を同時に行わない。
### P2: Pythonの段階的分割

想定構成（境界が確認できたものから追加する）:

```text
json-edit/
  generate.py             # 既存CLI入口
  mesh_population.py      # 既存stdin/stdout入口
  mjedit/
    paths.py              # プロジェクトルートと既定パス
    geometry.py           # 幾何正規化・領域判定
    config.py             # 設定読込・解析
    estat.py              # データ取得・CSV読込
    population.py         # 対象人口と来店換算
    huff.py               # 店舗選択確率
    scenario.py           # 割当・抽出・イベント生成
    pipeline.py           # 処理ステップの組み立て
    reports.py            # JSON・CSV・Markdown出力
    publish.py            # 公開処理
```

- [x] パス定数と純粋な幾何・計算関数から抽出する。
- [x] 設定解析、データ入出力、集計を順に抽出する。
- [x] 両入口から共通モジュールを利用し、人口ヘルパーの生成CLIへの依存を解消する。
- [x] `main()` を計算・生成・出力・公開のステップに分ける。
- [x] 移動後の一致を確認してから、8要素タプルをdataclassへ変更する。
- [x] 例外の内部整理と、CLI境界の既存終了コード・メッセージ維持を分けて確認する。

完了条件: 両入口が動作し、goldenと共通中間値が一致する。乱数の再seed、処理順の変更、丸め位置の変更を含まない。
### P3: 公開処理とフロント分離

- [x] 公開対象を明示し、HTML・CSS・JSをまとめてコピーできるようにする。
- [x] アセット更新が既存の `data/` や無関係なファイルを削除しないことを確認する。
- [x] CSSとJSの外出し後、公開先から参照が解決することを確認する。
- [x] 幾何・変換関数、API、サマリー、実行UI、編集機能の順に、依存関係を見て抽出する。
- [x] ES Modules移行時のスコープ、初期化順、イベント登録回数を確認する。
- [x] 状態の所有者を明確にし、モジュール間の循環参照を避ける。

完了条件: 公開先でJS/CSSの404と初期化エラーがなく、主要UI操作が維持される。静的配信の確認とdev APIの確認を別々に実施する。
### P4: 編集状態と履歴の整理

- [x] 空欄や入力途中の値を保持する編集ドラフトと、検証済み設定を区別する。
- [x] 地図の表示状態と設定値の所有範囲を定める。
- [x] 編集操作の開始・確定・取消を明示し、履歴更新の入口を整理する。
- [x] 連続入力・ドラッグの履歴粒度、50操作の履歴、Redo破棄、未保存表示を検証する。
- [x] 読込・プリセット切替・復元時のイベント再入と人口再計算を確認する。

完了条件: DOMイベントの偶然の順序に頼らず履歴が再現でき、未完成入力も失われない。パン・ズームは既存どおり履歴対象外とする。
### P5: 動作改善と仕上げ

- [x] 検証の正本を定める。Python・TS・ブラウザへ独立した業務ルールを増やさず、共有契約fixtureで整合を確認する。
- [x] 保存は同一ディレクトリの一時ファイル＋置換へ変更し、失敗時の旧ファイル保持とWindowsでの挙動を確認する。
- [x] 生成の入力を不変のスナップショットに結び付ける。相対GeoJSONの基準も保持する。
- [x] 生成の同時実行、人口処理の並列数、共有キャッシュ、公開途中の読取をそれぞれ扱う。
- [x] タイムアウト、stdout/stderr上限、起動失敗、stdinエラー、切断時の扱いを定義・検証する。
- [x] 人口計算のキャンセル、古い結果の無効化、同条件での再試行を確認する。
- [x] Windows予約名・末尾ドット・大小文字衝突を扱い、既存プリセットを黙って改名しない。
- [x] READMEとAPI・CLIの実装を同期する。
- [x] Python/API/ブラウザのテストをCIへ接続する。Turboを介する場合はjson-editソースとfixtureも入力・キャッシュキーへ含める。

完了条件: 各動作変更について、変更前後・互換性への影響・異常系テストが記録されている。性能キャッシュは計測が必要性を示してから別途検討する。## 7. 検証マトリクス

| 層 | 必須ケース | 判定 |
| --- | --- | --- |
| 設定 | 旧形式、ORの各表現、未知項目、既定値、相対ファイル | 受理・正規化・エラーが契約どおり |
| 幾何 | 円、穴、境界、MultiPolygon、重複、FeatureCollection | 変更前の挙動を保持。仕様修正は別途期待値を明示 |
| 人口 | 男女、年齢境界、95歳以上、欠損、0人、OR重複 | 合計と条件別内訳を区別し、最大来店率を確認 |
| Huff | 競合なし、beta=0、対称配置、魅力度・距離変更 | 通常入力の期待値と端の挙動を確認 |
| 生成 | 固定seed、割当、除外、車来店率、home_population | イベント順・数値・出力が一致 |
| API | CRUD、全既存メソッド、不正JSON、プロセス失敗 | ステータス・JSON・副作用が一致 |
| UI | 保存、読込、Undo/Redo、地図編集、プリセット、人口窓 | 操作後の設定・画面・リクエストを確認 |
| 非同期 | 応答逆転、無効入力への遷移、失敗後再試行 | 最新状態を古い結果で上書きしない |
| 公開 | 一時公開先でHTML・CSS・JS・dataを取得 | 欠落なし。データの意図しない削除なし |
| 連携 | scenarioスキーマ、Live/Repeatable要求、結果表示 | 既存のシミュレーター契約に適合 |

golden比較では `generatedAt` と一時ディレクトリ等の環境依存パスだけを限定的に正規化する。scenarioのイベント順や配列を勝手にソートしない。CSVは列・行順・丸め済み値を比較する。浮動小数点の許容差を使う場合は対象の指標と根拠を記録し、全出力へ一律の緩い許容差を設けない。

## 8. 実行コマンド

すべてリポジトリルートから実行する。以下は手順であり、成功記録ではない。

現状確認:

```powershell
git status --short
git diff -- apps/ui/vite.config.ts
python --version
node --version
npm --version
```

既存のUI検査:

```powershell
npm run type-check -w @moveet/ui
npm run test -w @moveet/ui
npm run build -w @moveet/ui
```

追加予定のPythonテストは、依存追加を抑えるため標準のunittestを第一候補とする。テストを実装した後に次を使用する:

```powershell
python -m unittest discover -s json-edit/tests -p "test_*.py"
```

API用Nodeテストと実ブラウザテストのコマンドは、設定導入時にここへ追記する。既存UIテストだけでブラウザ操作を検証したことにしない。

生成CLIを直接試す場合は、一時入力・fixture・一時出力先を指定し、通常は `--no-publish` を付ける。公開テストだけは `--publish-dir` に専用一時ディレクトリを指定する。人口ヘルパーは `JSON_EDIT_DATA_DIR` をfixtureへ向け、既定storesへのフォールバックは隔離したテスト環境で検証する。

環境不足で実行できないコマンドは「未実施」と記録し、代替の静的確認を同等の検証として扱わない。対象検査が通った後、変更範囲に応じた既存CI相当の検査を一度行う。

## 9. 停止・復旧条件

次の場合は後続段階へ進まず、直前の変更単位を調査する:

- 説明できない数値・イベント順・設定の欠落が生じた。
- テストが外部通信や現用ファイルの更新を必要としている。
- 自分の変更と利用者の既存変更を区別できない。
- 古い形式・相対パス・公開アセットの契約を破る。
- 新仕様の判断なしに、互換性のある入力を拒否する必要が生じた。

失敗時は入力、期待値、実際値、最小再現、直前の変更を記録する。原因が特定できない状態でgoldenを更新しない。復旧には保存した基準点と自分の差分を使い、未追跡ファイルの一括削除や作業ツリー全体のリセットを行わない。

## 10. 完了判定

- [x] 対象CLI、API、計算、編集操作、公開が必要なテストを通る。
- [x] 動作変更は機械的分割と分離され、互換性の扱いが説明されている。
- [x] 既知不具合・未確定仕様・未実施検証が隠されていない。
- [x] 現用設定・生成物・利用者の既存差分を意図せず変更していない。
- [ ] CIが追加テストを実際に検出・実行する。
- [x] README、実行コマンド、作業記録が実装と一致する。
## 11. 作業記録・再開情報

### 現在の状態

- 最終更新: 2026-12-30（JST）
- 完了: P0〜P4、P5（XSS局所修正、原子的保存とWindowsリトライ、予約名/大小文字衝突、タイムアウト・出力上限・生成ロック、README同期、共有契約fixtureでPython/JS整合、生成スナップショットとGeoJSONパス基準保持、共有キャッシュ/公開atomic化、人口並列キュー、人口Abort/失敗再試行の実ブラウザ試験、CIにPython/JS/API/実ブラウザテスト追加）
- 現在の段階: 全実装フェーズ完了。唯一、GitHub Actions上でのCI実行確認は未実施（設定追加とローカル実行のみ）
- 基準点の保存場所: `%TEMP%\opencode\json-edit-baseline-20261230\`
- 実行済み検証: Python unittest 50件成功、Node historyテスト3件成功、Node APIテスト8件成功、`npm run type-check -w @moveet/ui`成功、`npm run build -w @moveet/ui`成功、公開先のHTML/CSS/JS取得200（Vite再起動後）、ヘッドレスChromeで設定読込/β変更/Undo/Redo/空欄ドラフト保持/連続入力1操作/プリセット保存・読込・削除/人口窓詳細・最小化を確認（JS例外なし）
- 未実施: P4の状態・履歴整理、P5の検証正本統一・生成入力スナップショット・人口並列制御とキャンセル・CIへのPython/ブラウザテスト接続。全UIテストは基準点確認時に3008件成功・1件タイムアウト（`textLayerOutlines.test.ts`）・worker起動5件タイムアウトで、環境負荷によるものとして未解消
- 次の作業: P5残り（検証正本の共有、生成入力を不変スナップショットへ結び付ける、人口処理の並列制御・キャンセル・同条件再試行、CIへのPython/JS/API/ブラウザテスト接続）

### セッション記録テンプレート

```markdown
### YYYY-MM-DD / 作業単位

- 対象段階:
- 開始時の基準点:
- 変更対象:
- 維持した契約:
- 意図的に変更した動作:
- 実行コマンド・テスト件数・結果:
- 比較したgolden・fixture:
- 未実施の検証と理由:
- 発見した問題・判断の根拠:
- 復旧方法:
- 次に行う具体的な作業:
```

### 2026-12-30 / P0〜P3 + P5一部

- 対象段階: P0, P1, P2, P3, P5（一部）
- 開始時の基準点: 上記保存場所に開始時ソース・`stores.json`・公開コピー・`vite.config.ts`差分・SHA256・git状態を保存
- 変更対象: `json-edit/mjedit/*` 新設、`json-edit/generate.py`・`mesh_population.py` を薄い入口化、`json-edit/web/` のCSS/JS分離、`json-edit/tests/`、`apps/ui/server/json-edit-api.ts`、`apps/ui/vite.config.ts`、`apps/ui/vitest.node.config.ts`、`apps/ui/server/json-edit-api.test.ts`、`apps/ui/package.json`、`json-edit/README.md`
- 維持した契約: CLI引数・出力ファイル名/形式・golden、mesh_population stdin/stdout JSONとエラー終了コード、APIの既存ルート/メソッド/応答形、`stores.json`とプリセットの保存先、公開先の`/json-edit/`と`data/`
- 意図的に変更した動作: `log()`をtextContentベースにし初期「待機中…」を置換（XSS・表示改善）、`renderSummary`の店舗名等をエスケープ、設定/プリセット保存を同一ディレクトリ一時ファイル＋rename化、プリセット名の末尾ドット/空白・Windows予約名・大小文字衝突を拒否、Python helperのタイムアウト/出力上限、generate同時実行を409、プリセット/設定APIの不正入力は従来どおり400
- 実行コマンド・テスト件数・結果: `python -m unittest discover -s json-edit/tests -p "test_*.py"` 50件 OK、`npm run test:api -w @moveet/ui` 8件 OK、`npm run type-check -w @moveet/ui` OK、`npm run build -w @moveet/ui` OK、static fetch `text/css`/`text/javascript`/JSON 200、CDPスモーク成功（例外なし）。全UIテスト基準点は3008 pass / 1 timeout / 5 worker timeout（環境起因）
- 比較したgolden・fixture: `json-edit/tests/fixtures/estat/`（CP932合成28メッシュ）、`stores.fixture.json`、`json-edit/tests/golden/baseline/fixture-scenario*`、`json-edit/tests/UI_BASELINE.md`
- 未実施の検証と理由: 全UIテストはWSL環境のCPU制約でworkerタイムアウトが発生し完走できなかった（対象変更外のテスト）。P4は未着手。P5の障害注入（書き込み失敗時の旧ファイル保持）・生成入力の不変スナップショット・人口並列制限/キャンセル・CIのPython/ブラウザ接続は未実施
- 発見した問題・判断の根拠: `stores.json` の競合 `mizukami` が基準点時点で `attractiveness=1.21` であり、UI基準値は904人/日・18.7%が実測（以前の925/19.2%は1.0時）。`mesh_population.py` のgenerate依存を解消し、`load_stores` は `StoresConfig` dataclass化。Vite devはpublicディレクトリに新規JS/CSSを追加した直後の再起動が必要だった
- 復旧方法: 上記基準点ディレクトリのソースとSHA256で比較可能。`stores.json`・既定出力・公開データはスモーク中に変更していない（ハッシュ確認済み）
- 次に行う具体的な作業: P4の編集状態整理（失敗注入テスト追加、生成入力スナップショットをP5で実施）

### 2026-12-30 / P4 編集状態と履歴の整理

- 対象段階: P4
- 開始時の基準点: P0で保存した基準点＋P4開始時点の作業ツリー（P0〜P3/P5一部適用後）
- 変更対象: `json-edit/web/js/state.js`、`json-edit/web/js/history.js`、`json-edit/web/js/editor.js`、`json-edit/tests/js/history.test.mjs`、`json-edit/README.md`
- 維持した契約: 設定JSONの保存/読込形式、プリセット、地図操作、パン・ズーム非履歴、Undo/Redoの直近50操作・Redo破棄、空欄/入力途中のDOM値保持、人口APIのデバウンス再計算
- 意図的に変更した動作: 状態を `state.js`（`mapState`＝表示用ドラフト、`editorState.validatedConfig/draft/dirty/presetName`）へ集約。`history.js` の純粋な履歴管理へ分離（挙動は同じ）。`markDirty`/入力/復元時に未検証の生ドラフトを `editorState.draft` に同期。`fillEditor`/`collectEditorConfig` でドラフト境界を明示
- 実行コマンド・テスト件数・結果: `node --test json-edit/tests/js/history.test.mjs` 3件 OK、`python -m unittest discover -s json-edit/tests -p "test_*.py"` 50件 OK、`npm run type-check -w @moveet/ui` OK、`npm run test:api -w @moveet/ui` 8件 OK。CDPで空欄入力→エラー→Undo→Redo、連続入力（beta 0.2→0.3）の1操作Undo、新規編集でRedo無効、ホイール操作が履歴外、プリセット読込で履歴クリア・β復元を確認（JS例外なし、stores.json不変）
- 比較したgolden・fixture: golden 5ファイル（P2の生成CLI一致を維持）、`json-edit/tests/UI_BASELINE.md`
- 未実施の検証と理由: なし（追加CDP確認で、プリセット保存→active読込でβ0.5・904人/日、preset読込でβ0.4・913人/日へ人口窓が再計算されることを確認）
- 発見した問題・判断の根拠: DOMを生ドラフトの唯一の入力源としつつ、`editorState.validatedConfig`（最後に検証済みの設定）と `editorState.draft`（文字列のまま保持）を分けた。履歴のRedo破棄・50件上限をDOMテストから独立して検証できるようにした
- 復旧方法: P0基準点とSHA256、または本変更単位の差分を戻す。`stores.json` は変更していない
- 次に行う具体的な作業: P5残り（共有検証契約、生成入力スナップショット、人口並列/キャンセル/再試行、CI接続）

### 2026-12-30 / P5（残項目の一部）

- 対象段階: P5
- 変更対象: `json-edit/web/js/editor.js`、`apps/ui/server/json-edit-api.ts`・テスト、`json-edit/mjedit/publish.py`、`json-edit/mjedit/estat.py`、`json-edit/tests/test_contracts.py`・fixture、`.github/workflows/ci.yml`、README
- 維持した契約: CLI/API既存ルート・応答形、既存生成出力、stores.json、公開先パス、`/api/generate` の本文なし呼び出し（従来引数のまま）
- 意図的に変更した動作: `/api/generate` が任意のJSON本文 `{stores, config}` を受け取り、同一ディレクトリの一時スナップショットを `--stores` に渡して実行・終了後に削除（相対GeoJSONの基準を維持）。プリセットからactiveへ反映する際、相対GeoJSONパスを `configs/` 基準から `json-edit/` 基準へ rebase。公開ファイル書き込みを一時ファイル＋置換（WindowsのPermissionError時は短い再試行後フォールバック）に変更。e-Statキャッシュのダウンロード/展開を一時ファイル＋置換化。フロントの人口計算にAbortControllerと失敗時1回の同条件再試行を追加
- 実行コマンド・テスト件数・結果: Python unittest 51件 OK、`node --test json-edit/tests/js/history.test.mjs` 3件 OK、APIテスト9件 OK、`npm run type-check -w @moveet/ui` OK、`npx biome lint` 対象ファイルでエラーなし（警告のみ）。CDPでページ初期化・β変更・プリセット読込後の人口窓更新を再確認（JS例外なし）
- 比較したgolden・fixture: `tests/fixtures/contracts/config_cases.json`（Python検証テストで使用）、`tests/golden/baseline/`
- 未実施の検証と理由: 人口Abort/再試行・生成スナップショットの相対GeoJSON rebaseは実装したが、ブラウザからの直接障害注入試験は未実施。人口並列数制御は未実装。CIにはPython/JS/APIテストを追加したが、実ブラウザテストはCI未接続。`.github/workflows/ci.yml` は今回変更したがCI実行は未確認
- 発見した問題・判断の根拠: Windowsで公開先ファイルがViteに開かれていると `os.replace` がPermissionErrorになったため、短い再試行＋最終フォールバックを追加。`/api/generate` に本文がない既存呼び出しは従来と同一の `json-edit/generate.py` 引数で動作する
- 次に行う具体的な作業: 人口並列数のキュー/制限、Abort/失敗再試行のブラウザ試験、共有契約fixtureのTS/ブラウザ検証への統一、実ブラウザテストのCI接続

### 2026-12-30 / P5残件（並列制御・実ブラウザ試験・契約fixture・CI）

- 対象段階: P5残り
- 変更対象: `apps/ui/server/json-edit-api.ts`・テスト、`json-edit/web/js/contract.js`・`editor.js`・`geometry.js`、`json-edit/tests/js/contract.test.mjs`・`geometry.test.mjs`、`json-edit/tests/e2e/browser-smoke.mjs`、`json-edit/README.md`、`.github/workflows/ci.yml`
- 維持した契約: 既存APIルート・応答形、CLI/golden、stores.json、静的公開物。`maxPopulationConcurrent` 未指定時は2並列で超過分はキュー待ち
- 意図的に変更した動作: 人口ヘルパーを `maxPopulationConcurrent` で制限し超過リクエストを直列に待機。共有audience検証を `contract.js` に置き、ブラウザは同モジュールを利用、Pythonと同じ `config_cases.json` fixtureで整合を検証。相対GeoJSONパス変換を `geometry.js` に抽出してテスト。`browser-smoke.mjs` で実ブラウザの古い応答破棄（Abort）と同条件1回再試行を検証
- 実行コマンド・テスト件数・結果: Python unittest 51件 OK、Node JSテスト6件 OK（history3・contract2・geometry1）、実ブラウザ smoke OK（初期表示・abort/stale response・failure retry、リクエスト5件、例外なし）、APIテスト10件 OK（並列キュー含む）、`npm run type-check -w @moveet/ui` OK、対象Biome lint エラーなし（警告のみ）。CDPでβ0.4→active0.5→preset0.4の人口窓再計算も確認
- 比較したgolden・fixture: `tests/fixtures/contracts/config_cases.json`、`tests/golden/baseline/`
- 未実施の検証と理由: GitHub Actions上の実CI実行はリポジトリへのpush/PR操作を行わないため未確認。CI設定（setup-python、Python/Node/実ブラウザテスト、Turboキャッシュキー）は追加済み
- 発見した問題・判断の根拠: 人口並列数はAPIミドルウェア内のキューで制御（1プロセス内のみ）。実ブラウザ試験は外部ネットワークなしで `json-edit/web` とモックAPIをNodeサーバーで配信し、Chrome CDPで操作するためCIでも再現可能。WindowsではChrome終了直後の一時プロファイル削除が忙しい場合があるためクリーンアップを許容
- 復旧方法: P0基準点とSHA256、または本変更の差分。`stores.json` は未変更（SHA256不変）
- 次に行う具体的な作業: なし（残りはGitHub Actions実行確認のみ）

### 2026-12-31 / ポリゴン商圏の面積按分

- 依頼: ポリゴン内人口をメッシュとの重なり面積で按分する。
- 変更対象: `mjedit/coverage.py`（新設）、`estat.py`、`population.py`、`reports.py`、`tests/test_coverage.py`（新設）、`requirements.txt`（新設）、README、CIの依存インストール。
- 意図的に変更した動作: ポリゴン商圏の人口・従業者・年齢性別人口を共通の面積比で重み付け。中心が外でも面積が重なれば採用し、途中の小数を保持。Shapelyで穴・交差・和集合を処理し、球面面積比を使用する。一つのMultiPolygon内の重複は一度だけ数える。自己交差・面積ゼロ・非有限座標・日付変更線をまたぐポリゴンは明示的エラー。
- 維持した契約: 円商圏の中心点判定、CLI/API入口・応答形、Huffの中心点距離、トリップの中心点位置、最終割当・丸め。既存の円商圏goldenは更新していない。
- 実行コマンド・テスト件数・結果: `python -m unittest discover -s json-edit/tests -p 'test_*.py'`、61件すべて成功（新規10件）。Windows Python 3.14 / Shapely 2.1.2。部分重複30%、穴、リング向き、重複・分離領域、緯度による面積差、凹形状、境界接触、不正形状、四分割メッシュ、人口/従業者/年齢性別の重み、人口CLIと生成CLIの整合を検証。
- 副作用: テストはfixtureと一時出力先を利用。現用stores.json、out、公開データを再生成していない。
- 未実施の検証と理由: WSLのShapely確認は `Wsl/Service/CreateInstance/E_ACCESSDENIED` で実行できず、WSL上のAPI・実ブラウザ・GitHub Actionsは未確認。別Python環境では `python -m pip install -r json-edit/requirements.txt` が必要。
- 制約: メッシュ内の密度は均一、地球は球面近似。UIの別ポリゴンウィンドウ間の合計は従来の単純合計なので重複領域を含む。生成済みサマリーへの反映には再生成が必要。
- 次の作業: 実際にAPIを起動するPython環境の依存を確認し、必要時にポリゴン設定から再生成する。

### 2026-12-31 / 稼働中APIのShapely不足を解消

- 原因: Windows Pythonには導入済みだったが、Vite人口APIが使うWSLの `/usr/bin/python3`（3.12）にはShapelyがなかった。
- 対応: `python3 -m pip install --user --break-system-packages -r json-edit/requirements.txt` でWSLユーザー領域へShapely 2.1.2を追加。既存numpyを利用し、OS管理パッケージは変更していない。
- 検証: 稼働中の `http://localhost:5012/json-edit/api/config` を読み、同じ設定で `/json-edit/api/population` を呼び出して `ok: true` を確認。31メッシュ、総人口20978.378248479123、条件適合人口10425.946534105513。
- 設定保存・シナリオ再生成は行っていない。ブラウザは再読み込みで人口計算を再実行できる。

### 2026-12-31 / 人口計算が完了しない問題の修正

- 原因: フロントが同一条件判定の前に実行中リクエストをabortしていたため、パン・ズーム・再描画で「計算中」が残った。APIはキューへスロットを渡す際に実行件数を減らさず加算しており、キューを処理した後に新しい計算が始まらなくなった。複数ポリゴンでは成功した領域が失敗した領域の再試行状態をリセットし、再試行が続く経路もあった。
- 変更対象: `web/js/editor.js`、公開用同ファイル、`apps/ui/server/json-edit-api.ts`、APIテスト、新規 `population-queue.test.ts`、`tests/e2e/browser-smoke.mjs`、README。
- 対応: 同一条件では進行中の要求を維持。無効入力・条件変更では旧応答を無効化。再試行はバッチ全体の完了後1回に限定。ブラウザは65秒で失敗表示。APIのスロット計数を修正し、切断された待機要求の除去、待機30秒の上限、二重解放・切断後応答の抑止を追加。
- 検証: WSLでAPIテスト15件成功、UI型検査成功。Windows実Chromeで初期表示・古い応答の破棄・同条件再試行・計算中の地図再描画・一部ポリゴン失敗時の再試行上限・通信が応答しない場合の時間切れ表示を確認（12リクエスト、例外なし）。時間切れ試験のみテスト側で65秒を100msに短縮。
- テスト補正: 既存のHTTPキューテストは同時fetchの到着順を仮定しタイムアウトしたため、最初の要求の起動を待ってから次を送るように変更。キュー処理後の新規要求も検証した。WindowsのnpmはWSL側の依存を利用できないため、APIテストはWSLで実行。
- 稼働環境への反映: 公開用editor.jsを原本から更新しハッシュ一致を確認。Windows側の編集だけではViteのAPIが更新されず旧キューが残っていたため、WSLからvite.config.tsの時刻を更新して設定再読込を実施（内容は不変）。再読込前の検証要求は切断された。
- 実機結果: 再読込後、人口APIに4件同時＋後続1件を送り全件成功。所要時間は約2.07秒、2.09秒、3.47秒、3.50秒、後続1.93秒。全件の人口値20978.378248479123は一致。HTTPで配信されるJSも原本と一致。
- 副作用: 現用設定、シナリオ、生成サマリーは変更していない。既存ブラウザタブは再読み込みが必要。
