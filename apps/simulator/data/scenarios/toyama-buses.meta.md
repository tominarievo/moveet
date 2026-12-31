# Toyama 5 km GTFS bus scenario (1/5 weekday sample)

Generated: 2026-12-29
Sample service date: **2027-01-13 (Wednesday, regular weekday timetable)**
Map: `toyama-5km` (bbox `137.23509,36.642146,137.347237,36.732078`)

## What is included

- All Toyama Prefecture GTFS feeds listed on [GTFSデータリポジトリ](https://gtfs-data.jp/search?pref=%E5%AF%8C%E5%B1%B1%E7%9C%8C)
  were downloaded from the public API (`https://api.gtfs-data.jp/v2/feeds?pref=16`, feed zip files).
  Feed status on the sample date is recorded in `toyama-buses-feeds.csv`.
- Kept bus (`route_type=3`) trips that are active on the sample date, have at least two consecutive stops
  inside the `toyama-5km` map bbox, and whose in-map segment starts between 07:00 and 01:00 the next day.
- `chitetsushinaidensha` (富山地方鉄道市内電車) is excluded because it is a tram, not a bus, even though
  its GTFS `route_type` is 3. `jojocommunitybus` is excluded because that feed ended on 2025-10-31
  (it moved to demand service and has no service on the sample date). Train/other feeds have no stops in
  the map bbox, and all remaining Toyama bus operators do not reach the bbox.

### Sampling ("1/5")

There are **251 eligible weekday bus trips** in the map bbox. Within each feed, trips were sorted
by their first in-map departure time and every 5th trip was taken (indices 0, 5, 10, ...; rounding up for
feeds with fewer than five trips). This gives **52 sampled trips (20.7% of 251)**:

| Feed | Operator | Feed name | Eligible trips | Sampled (1/5) |
|---|---|---:|---:|---:|
| `chitetsubus` | 富山地方鉄道 | 富山地方鉄道バス | 225 | 45 |
| `horikawaminamicommunitybus` | 富山市 | 堀川南地域コミュニティバス | 8 | 2 |
| `kamiichi` | 上市町 | 上市町営バス | 16 | 4 |
| `tateyama` | 立山町 | 立山町営バス | 2 | 1 |
| **Total** | | | **251** | **52** |

Every sampled trip's source is in `toyama-buses-trips.csv`.

## GTFS sources and attribution

Source: **GTFSデータリポジトリ (gtfs-data.jp)**, Toyama Prefecture feeds. All feeds used here are
**CC0 1.0**. Feeds: `chitetsubus` (富山地方鉄道バス), `horikawaminamicommunitybus` (堀川南地域コミュニティバス), `kamiichi` (上市町営バス), `tateyama` (立山町営バス).
The feed metadata (last updated / valid range) is in `toyama-buses-feeds.csv` and on gtfs-data.jp.

> 出典: GTFSデータリポジトリ（gtfs-data.jp）の富山県GTFSデータ（CC0 1.0）を加工して作成。

## How trips are converted to Moveet events

- GTFS times are clipped to the **longest consecutive run of stops inside the map bbox**. A trip that
  starts or ends outside the 5 km map is simulated only for its in-map segment.
- Scenario clock starts at **07:00** (same default as `toyama-store-od`). `at = first in-map
  departure seconds since midnight - 07:00`; `duration = 64800` s ends at 01:00 the next day.
- Each sampled trip has three events at its departure time:
  1. `spawn_vehicles` with `vehicleTypes: { "bus": 1 }` (one bus per sampled trip; IDs `scenario-0`, `scenario-1`, ...),
  2. `relocate_vehicle` to the first in-map stop,
  3. `dispatch` along the remaining in-map stops as waypoints.
- GTFS has scheduled dwell = 0 s at every stop in these feeds, so each intermediate stop gets
  `dwellTime: 1` s (the schema requires a positive dwell; omitting it would pick a random 10–60 s).
  Buses follow the road network from stop to stop; their simulated driving time is Moveet's road speed,
  not the GTFS timetable.
- Bus vehicles use Moveet's built-in `bus` profile (max 40 km/h, avoids residential roads, capacity 40).
  No passengers are loaded/unloaded; this is bus traffic only.
- **Run with `IDLE_VEHICLES=hold`** so buses that finished their trip stay at the last stop instead of roaming.
- Total: 52 buses, 156 events, 550 dispatch waypoints.

## Generated files

- `toyama-buses.json` — scenario (52 buses, 156 events, 550 dispatched legs)
- `toyama-buses-trips.csv` — every sampled trip (feed, route, trip_id, in-map stops, vehicle id, scenario `at`)
- `toyama-buses-feeds.csv` — status of all 31 Toyama GTFS feeds on the sample date
- `toyama-store-od-buses.json` — optional combined scenario with the store OD scenario (buses use `capacity: 0` there so they cannot take store jobs)

## Verification (headless)

Run with `IDLE_VEHICLES=hold`, `--vehicles 0`, seed 1, on `toyama-5km`:

```text
64800s simulated in 7217ms wall, 156/156 events
Vehicles: 52, avg 20.4 km/h, 269.05 km driven
Routing: 550 requested, 550 routed, 0 without a route, 0 superseded, 0 failed
Traffic: 161 stops, 5377s lost at signals, longest queue 1, 0 gridlocks resolved
PASS buses keep moving (fleet average >= 10 km/h)  got 20.38 km/h (52 vehicles)
PASSED (1 assertions)
```

## How to run

The `toyama-5km` map is not in the repo; the simulator README (Scenario Harness) says how to build it.
From the repo root:

```bash
IDLE_VEHICLES=hold npm run scenario -w @moveet/simulator -- toyama-buses --network data/maps/toyama-5km/network.geojson --vehicles 0 --seed 1
```

In the UI: open **Session → Scenarios**, load `toyama-buses.json`, choose **Repeatable**, leave
`Vehicles at start` empty/0, and Start. Keep the live simulator on `toyama-5km`; the scenario brings its
own buses. To run with the exact same conditions as the headless check, restart the simulator with
`IDLE_VEHICLES=hold`.
