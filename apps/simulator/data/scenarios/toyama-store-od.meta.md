# Toyama 5 km store OD scenario

Generated: 2026-12-29
Center: `36.6871115892199, 137.29116347169855` (store dropoff for every job)  
Radius: 5 km (mesh centers within the circle)  
Map: `toyama-5km` (bbox `137.23509,36.642146,137.347237,36.732078`)

## Sources

- **Nighttime population**: e-Stat 統計GIS, 令和2年国勢調査 (2020 Census), 500m mesh, JGD2011,
  table `T001141` (`人口及び世帯`), field `T001141001` = 人口（総数）.
  Download: `https://www.e-stat.go.jp/gis/statmap-search/data?statsId=T001141&code=16&downloadType=2`
- **Employees 16:00-20:00**: e-Stat 統計GIS, 令和3年経済センサス‐活動調査 (2021 Economic Census),
  500m mesh, JGD2011, table `T001163` (`産業（中分類）別事業所数及び従業者数`),
  field `T001163108` = 従業者数 Ａ～Ｓ全産業. (Interpreted "終業メッシュ" as 従業者メッシュ.)
  Download: `https://www.e-stat.go.jp/gis/statmap-search/data?statsId=T001163&code=16&downloadType=2`

Attribution: 政府統計の総合窓口(e-Stat)「令和2年国勢調査」「令和3年経済センサス‐活動調査」を加工して作成。

## Area totals and scaling

- 5 km circle meshes: population 293 meshes; employees 276 meshes (3782 establishments).
- Population total: **101,180** persons → **1,012 jobs**; exact factor **99.980237 persons/job** (nominal 1:100).
- Employee total: **43,207** employees → **432 jobs**; exact factor **100.016204 employees/job** (nominal 1:100).
- Total jobs in scenario: **1,444**. To return to actual counts, multiply job counts by the factor above;
  `toyama-store-od-cells.csv` keeps the exact original mesh counts and assigned job count for every mesh.
- Allocation: Hamilton largest-remainder method, proportional to each mesh's raw count.
- Timing: within each window, the assigned trips are deterministically shuffled
  (seeds 20261229 / 20261230) and evenly spaced, so mesh origins are mixed across the window.
- Fleet: 500 cars; one job = one trip from mesh center to the store.

## Time windows (scenario clock)

The scenario runner starts at 07:00 by default, so:

| Event | Clock time | Scenario `at` |
|---|---|---|
| Spawn 500 cars | 16:00 | `32400` |
| Employee OD trips | 16:00–20:00 | `32400`–`46800` |
| Population (nighttime) OD trips | 20:00–24:00 | `46800`–`61200` |
| Scenario end + clearance | 01:00 next day | `64800` |

## How to run

The `toyama-5km` map is not in the repo; the simulator README (Scenario Harness) says how to build it.
From the repo root:

```bash
IDLE_VEHICLES=hold npm run scenario -w @moveet/simulator -- toyama-store-od --network data/maps/toyama-5km/network.geojson --vehicles 0 --seed 1
```

`IDLE_VEHICLES=hold` keeps unassigned vehicles stationary so they do not add extra roaming traffic.
The scenario uses the default time-of-day traffic profile; add `set_traffic_profile` events if you need
different weekday/Saturday/Sunday demand.
