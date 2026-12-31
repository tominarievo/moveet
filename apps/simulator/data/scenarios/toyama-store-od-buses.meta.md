# Toyama 5 km store OD + 1/5 GTFS buses (combined scenario)

This is a convenience merge of two scenarios; their own metadata files are the source of truth:

- `toyama-store-od.json` / `toyama-store-od.meta.md`: 500 cars, 1,444 store OD jobs (16:00–24:00) from
  e-Stat 2020 Census population and 2021 Economic Census employee 500 m meshes, scaled 1:100.
- `toyama-buses.json` / `toyama-buses.meta.md`: 52 bus trips, a 1/5 weekday sample (2027-01-13) of
  GTFS bus trips in the toyama-5km map bbox from four Toyama Prefecture bus feeds (CC0 1.0).

## Differences from running the two separately

- Bus `spawn_vehicles` events set `capacity: 0`, so buses cannot be assigned store OD jobs (the OD fleet
  remains 500 cars; buses only run their GTFS dispatches).
- Total events: 1,445 store-OD events + 156 bus events = 1,601 events (sorted by `at`).
- Store OD keeps its original assertions; one `fleet_avg_speed` assertion (>= 10 km/h) is added as a
  movement sanity check for the combined run.

## Verification (headless)

Run with `IDLE_VEHICLES=hold`, `--vehicles 0`, seed 1, on `toyama-5km`:

```text
64800s simulated in 50152ms wall, 1601/1601 events
Vehicles: 552, avg 28.4 km/h, 12173.25 km driven
Jobs: 1444 created, 1444 complete, 0 failed, 0 cancelled, 0 unfinished
Routing: 3438 requested, 3438 routed, 0 without a route, 0 superseded, 0 failed
Traffic: 5344 stops, 141124s lost at signals, longest queue 5, 0 gridlocks resolved
PASS all jobs completed
PASS failed jobs <= 0
PASS fleet keeps moving (average >= 10 km/h)  got 28.45 km/h (552 vehicles)
PASSED (3 assertions)
```

## Run

The `toyama-5km` map is not in the repo; the simulator README (Scenario Harness) says how to build it.
From the repo root:

```bash
IDLE_VEHICLES=hold npm run scenario -w @moveet/simulator -- toyama-store-od-buses --network data/maps/toyama-5km/network.geojson --vehicles 0 --seed 1
```
