# テスト用 fixture

すべて人工データです。外部通信なしで `json-edit/generate.py` と `json-edit/mesh_population.py` を検証するために置いています。

- `estat/tblT001141H16.txt` — 人口（CP932、28メッシュ）
- `estat/tblT001163H16.txt` — 従業者（CP932、28メッシュ）
- `estat/tblT001173H16.txt` — 5歳階級・男女別人口（CP932、28メッシュ）
- `stores.fixture.json` — 半径1.5kmの商圏、OR条件2件、競合2店、scale=5

fixtureのデータは乱数seed固定の合成値であり、実在の統計値ではありません。
生成goldenは `json-edit/tests/golden/baseline/` にあります。
