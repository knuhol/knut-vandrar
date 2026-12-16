# Garmin tracking operations

Use **Garmin inReach → Tracking status** or **Field** to diagnose missing progress. Compare server
polling, feed coverage, and the age of the latest valid fix separately.

**Arm discovery only when ready to share the hike and live tracking publicly.** The first
eligible fix publishes the hike immediately. Discovery assigns an area only if exactly one
published area matches. A draft area does not count. Without a unique match, the hike remains
public with an automatic name and can be assigned a published location later.

## Diagnose poll and feed status

1. Confirm the environment and tracking state. Armed discovery is waiting for its first eligible
   fix. An ongoing hike receives observations. Idle timestamps describe the last activity. Local
   replay uses its own clock.
2. Compare **Last poll attempt**, **Last successful poll**, the server cadence, and the next retry.
   A failed workspace refresh shows the last known state with a stale indication.
3. Compare **Feed checked through** with the latest point and the device reporting interval.
   Coverage is the end of the read window. The device interval determines when a point is overdue.

| Status                            | Action                                                                                                                           |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| No poll yet                       | Confirm the saved connection, the tracking trigger, and API startup.                                                             |
| Successful poll with no new point | Check the device interval and feed. Empty readings, invalid fixes, and duplicates can all yield this result.                     |
| Credentials rejected              | An authorized operator can test and update the saved account. Keep credentials out of support records and logs.                  |
| HTTP 429                          | Allow the scheduled one-hour backoff. Connection tests are separate requests.                                                    |
| Feed unavailable                  | Compare provider reachability with API and database health. Coverage stays at the last confirmed window until a successful read. |
| Processing failed                 | Check the failed job and last confirmed cursor. A retained batch may be durable even if a derived update failed.                 |

The API health endpoint checks database reachability. Poll status and logs indicate tracking
progress. A scheduler tick may complete because no poll is due or another process holds the lease.

## What survives a restart

- The worker serializes polling with a PostgreSQL advisory lock. Local operational replay excludes
  live polling.
- Discovery records a cursor. An eligible fix can create one provisional hike. A failed handoff
  preserves the armed state and prior cursor for retry.
- Live reads cover up to seven days and overlap the previous window by two days. The provider
  requests whole seconds, and the application applies the exact tracking boundary. Observation
  identities prevent duplicate insertion.
- Ingest retains raw observations and coverage before reconciling derived values. Protected
  editorial values survive later observations. Derived writes can roll back independently. If the
  enclosing transaction fails, the batch also rolls back.

## Recover or finish tracking

Wait for catch-up to reach the intended cutoff before completing or aborting a hike. The transition
attempts one bounded final read. Record any reported warning and preserve independent recordings
when upstream history has expired. [Importing recordings](track-imports.md#actual-evidence)

Rehearse operational recovery on disposable stores with matching
[database, media, and keys](database-backups.md). Verify cursor movement, retained fixes without
duplicates, protected edits, and public publication state after restarting. Track known gaps
separately from observations that were recovered. Use [local replay](dynamic-maps.md#local-replay)
or synthetic observations for isolated testing.
