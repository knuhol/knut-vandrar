# KV-55 V58 · Distance and elevation investigation

## Bergslagsleden · Back to a quieter routine

The 16 original Garmin Connect GPX recordings contain 46,477 eligible trackpoints in 16 segments. The owner’s independent Garmin ascent total was **5,902 m**. The GPX exports contain elevation and timestamp samples but supply no aggregate Garmin distance, ascent or descent. The activity summaries and Garmin distance totals were unavailable.

| Measurement                            |  Before V58 |    With V58 |
| -------------------------------------- | ----------: | ----------: |
| Recorded GPX distance                  | 299.2804 km | 299.2804 km |
| Recorded GPX ascent                    |   7,650.6 m |   5,898.2 m |
| Recorded GPX descent                   |   7,557.8 m |   5,795.2 m |
| Planned distance, 17 Plotaroute stages |  286.567 km |  286.168 km |
| Planned ascent, effective traversal    |     5,661 m |     4,981 m |
| Planned descent, effective traversal   |     5,503 m |     4,819 m |
| Imported inReach distance              |  237.868 km |  237.868 km |
| Imported inReach ascent                |     3,779 m |     3,763 m |

The original report’s Plotaroute reference of **266.241 km, 4,622 m ascent and 4,370 m descent** omitted stage 1. Stage 1 supplies **19.927 km, 359 m ascent and 449 m descent**. The selected itinerary contains all 17 stages. Its canonical import reversed the source file orientation and the hike traverses the canonical itinerary backward, so the two reversals cancel. The 17-stage source and effective totals agree. The owner’s manual ascent remained 200 m in the exact acceptance-snapshot rehearsal. The new recorded, planned and inReach candidates were available separately.

## Adopted elevation calculation

Each continuous run uses the investigated **3 m hysteresis**. The first valid height establishes a low point. Update that low point while the rise stays below 3 m. Once the rise reaches 3 m, keep the full climb from the low point to the running peak. A fall of at least 3 m confirms the peak and starts the next run of the climb detector at the current height. Include a final climb if it reached the threshold. Compute descent by applying the same detector to each run in reverse. This exchanges ascent and descent when the same geometry is reversed.

Planned geometry and raw recorded GPX reset at segment boundaries and gaps in elevation. For an Aborted stop inside an edge, clip the stopping stage at the existing projected point and interpolate its elevation using that edge's endpoints. Run the detector on the clipped geometry. Fully traversed stages retain their complete-stage metrics.

Timed KML, live inReach and eligible recorded fixes share the same detector and retain their existing filters. An independent recording segment, a nonpositive interval, a gap beyond 45 minutes or a speed above 6 m/s breaks continuity. A missing elevation breaks the run. Raw GPX and timed overall candidates still require a complete elevation pair for every eligible edge. Stage statistics can measure available pairs, while an aggregate relies on complete elevation coverage or a valid supplied metric for each contributing stage.

The threshold reduces noise from repeated small rises. It can also omit real short climbs or descents below 3 m. Input density, elevation quality and segment boundaries still matter. The Garmin comparison is independent of the chosen implementation. The earlier median and 5 m variants yielded 6,358.6 m and 5,423.8 m respectively. FIT import, Garmin method research and new distance filtering remain outside KV-55.

## Supplied Plotaroute measurements

The bundle captures the original `Distance`, `Ascent` and `Descent` strings as `TrackRoute.details.source`. Each valid value takes precedence for the complete associated stage. Distance accepts positive kilometres or miles. Elevation accepts nonnegative metres or feet, with an optional parenthetical rate annotation. Values convert to metres. Invalid or unavailable values fall back independently.

The compiler reads the effective direction of each geometry file after canonical import and hike traversal. Against the source direction it exchanges ascent and descent. A newly stored source is bound to the hash of the accepted geometry. The compiler checks the older source digest where available and uses the co-stored original geometry for older bundles without a digest. A geometry replacement keeps the original source strings and records their original association, so those strings cannot supply totals for different GPX content. The clipped stopping stage uses its measured geometry and never prorates full-stage totals.

The numerical model keeps the existing horizontal Haversine distance, including the radius of **6,371,008.8 m**, and preserves stage matching and stopping projection. Hike distances round to two decimals in kilometres and ascent rounds after aggregation. Stage figures round individually for display. Overlapping recorded GPX segments can contribute independently. Raw GPX and timed inReach use different evidence and eligibility rules.

## Persistence

The standard recalculation and metrics-only refresh share the same candidate function. The wand priority stays Recorded GPX → Planned → eligible inReach. Protected distance and ascent are preserved. Stage statistics are derived from the compiled route. A metrics-only refresh updates the saved distance/ascent candidates, including relevant saved conflict alternatives. It leaves stage results, overnight stays and source records intact.

Rehearsals refreshed 14 hikes from an acceptance snapshot and 11 hikes from a migrated archive copy. A second preview reported zero changes on both. All 119 stage rows in each copy and the protected metric values, stays, routes and evidence matched their pre-refresh fingerprints. A separately authorised fresh import requires its matching media. See the [transfer and verification requirements](kv-55.md#v58-metric-refresh).

Implementation [Elevation totals](../backend/src/knut_vandrar_backend/maps/elevation.py) · [Clipping](../backend/src/knut_vandrar_backend/maps/progress.py) · [Source metrics](../backend/src/knut_vandrar_backend/tracks/source_metrics.py) · [Compiled itinerary](../backend/src/knut_vandrar_backend/tracking/routes.py) · [Timed observations](../backend/src/knut_vandrar_backend/tracking/statistics.py) · [Wand candidates](../backend/src/knut_vandrar_backend/hikes/metrics.py)

## Recorded file comparison

All files have one segment, all listed points pass the tracking window, and the intervals are UTC. The ascent and descent columns show the original unfiltered accumulation. No time intervals overlap. No edge between files contributes to the calculation. The last column shows the gap to the previous file that was excluded. The 15 excluded gaps sum to 276.65 m. No segment joins or Garmin aggregate fields were present.

| Garmin GPX filename        | Trackpoints | Time interval (UTC)          | Distance (km) | Ascent and raw gain (m) | Descent (m) | Excluded gap (m) |
| -------------------------- | ----------: | ---------------------------- | ------------: | ----------------------: | ----------: | ---------------: |
| `activity_24399469924.gpx` |       3,353 | 2026-09-17 10:52:53–16:38:09 |        20.964 |                   604.6 |       551.2 |             0.00 |
| `activity_24408332288.gpx` |       2,279 | 2026-09-18 08:24:01–13:59:25 |        16.338 |                   320.6 |       342.6 |            13.56 |
| `activity_24423932410.gpx` |       2,977 | 2026-09-19 07:55:13–15:35:02 |        23.076 |                   396.0 |       415.4 |             4.17 |
| `activity_24435345706.gpx` |       1,654 | 2026-09-20 14:00:29–16:59:24 |        11.937 |                   233.6 |       267.0 |            83.89 |
| `activity_24444839747.gpx` |       2,788 | 2026-09-21 08:41:08–15:31:15 |        21.229 |                   481.0 |       435.4 |             6.37 |
| `activity_24459504837.gpx` |       4,542 | 2026-09-22 08:29:45–16:34:34 |        24.787 |                   837.8 |       759.8 |             2.65 |
| `activity_24473930566.gpx` |       3,357 | 2026-09-23 08:01:51–15:11:45 |        20.507 |                   553.4 |       516.4 |             6.18 |
| `activity_24473931632.gpx` |         415 | 2026-09-23 16:03:39–16:37:40 |         3.213 |                    54.0 |        98.0 |            56.06 |
| `activity_24481331866.gpx` |       2,512 | 2026-09-24 07:16:04–12:32:26 |        13.872 |                   391.2 |       451.6 |             7.58 |
| `activity_24495191587.gpx` |       3,377 | 2026-09-25 07:53:19–15:49:21 |        23.013 |                   523.2 |       537.4 |             4.92 |
| `activity_24519401906.gpx` |       3,692 | 2026-09-26 07:38:45–15:12:01 |        24.447 |                   588.6 |       592.6 |            43.78 |
| `activity_24519404889.gpx` |       3,293 | 2026-09-27 07:43:43–15:11:49 |        22.943 |                   524.6 |       512.0 |             5.04 |
| `activity_24529883631.gpx` |       3,282 | 2026-09-28 07:58:55–14:02:54 |        19.707 |                   617.4 |       499.4 |            16.86 |
| `activity_24544249865.gpx` |       3,778 | 2026-09-29 07:43:50–14:47:55 |        23.045 |                   608.0 |       776.0 |             6.29 |
| `activity_24555672490.gpx` |       3,234 | 2026-09-30 08:27:44–14:09:11 |        18.492 |                   607.8 |       474.0 |            10.17 |
| `activity_24568163965.gpx` |       1,944 | 2026-10-01 07:41:20–10:39:04 |        11.712 |                   308.8 |       329.0 |             9.12 |
| **Total**                  |  **46,477** | **16 segments**              |   **299.280** |             **7,650.6** | **7,557.8** |       **276.65** |

## Additional owner acceptance evidence

| Dataset | Metric | Garmin reference | Knut vandrar | Deviation |
| --- | --- | ---: | ---: | ---: |
| Bergslagsleden | Ascent | 5,902 m | 5,898.2 m | −0.064% |
| Sörmlandsleden | Distance | 639.811 km | 638.480 km | −0.208% |
| Sörmlandsleden | Ascent | 11,249.93 m | 11,627 m | +3.352% |

Sörmlandsleden uses 34 original Garmin GPX recordings from 30 April to 31 May 2026. A fresh import into a disposable copy reproduced 638.480 km and 11,627 m. The owner independently confirmed Jämtland also meets the ±5% tolerance and supplied no exact reference values. The shared 3 m hysteresis and approved source priorities received continued owner approval.
