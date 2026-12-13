# When a live hike stops updating

Start in **Garmin inReach → Tracking status** or open **Field** on the phone. The first question is whether the server is checking the feed. A successful poll can return no new GPS fix. An old point alone says little about server health.

## Read the evidence

1. Confirm the hike and activity. An armed tracker waits for the first valid fix after activation. An ongoing hike receives the fixes. Idle timestamps describe past activity. A local replay runs on a separate clock.
2. Compare **Last poll attempt** and **Last successful poll** with **Server polling interval**. Check **Last poll result** and the next due time. Ages start from the server clock. During a failed refresh, the displayed state is the last one received.
3. Compare **Feed checked through** with the last point. Coverage describes the end of the window read by the server. It cannot prove the device generated or transmitted a point. The device tracking interval governs when a point is overdue.
4. Check whether a subsequent read advances coverage, preserves the hike and keeps the editor’s corrections. On a recovered feed the worker can take several polls to reach the present.

| Observation | Interpretation and next action |
| --- | --- |
| No poll yet | Confirm the intended trigger, a live configuration and the service start time. A manually started hike may have a much earlier tracking start. That date cannot establish how long the poller has been waiting. |
| Successful poll with no new points | The window had no newly retained valid fix. Repeated observations, invalid fixes and an empty response can all produce this result. Check the device interval before treating it as a gap. |
| Credential rejection | A fresh connection check can confirm the saved account. Only an authorized operator may correct the saved credential. Never put it in a ticket, screenshot or log. |
| Retry due after a rate limit | Leave the worker to retry. An HTTP 429 schedules an hour of backoff. An isolated connection check is a separate request. Repeating it can prolong the problem. |
| Feed unavailable | Compare provider reachability with API and database readiness. The last confirmed window should remain unchanged until a successful read. |
| Server processing failed | Check the last confirmed cursor and the failed job. A retained batch may already be durable even though derived edits failed. The next cycle reads the original evidence again. |
| Stale or unavailable | Check that the intended live target still exists and compare the last attempt to the cadence. Verify storage identity, startup checks, service supervision and database connectivity. Preserve the current stores and the last useful evidence. |

The API health endpoint checks database reachability. It cannot vouch for a poll, a GPS fix, optional work or complete upstream history. Scheduled job logs distinguish a completed call from a raised exception. A completed scheduler tick can also mean the lease was held elsewhere or no work was due.

## What survives a restart

[The worker](../backend/src/knut_vandrar_backend/tracking/worker.py) coordinates through a database transaction and an advisory lock. Each application process may wake the scheduler. Only the lease holder can poll. A running local replay excludes live work.

- **Discovery.** An empty window advances the discovery cursor. A valid observation can start one provisional hike. The handoff runs inside a savepoint. Failure preserves the arm and its previous cursor for retry.
- **Collection.** Live reads cover up to seven days and overlap the previous window by two days. The provider requests whole seconds. A late observation on the first second belongs to the window only if the precise tracking boundary permits it. The hike and source identity prevent double insertion.
- **Reconciliation.** [Ingest](../backend/src/knut_vandrar_backend/tracking/ingest.py) retains raw observations before deriving changes. Protected manual choices survive later input. A publication conflict records candidates for review. A failed derived update can roll back independently of the received points and coverage. Losing the outer transaction still rolls the whole batch back.
- **Finishing.** Check that catch-up has reached the intended cutoff before completing or aborting. The [terminal transition](../backend/src/knut_vandrar_backend/tracking/completion.py) attempts one bounded final read. Record any reported warning. Data already expired upstream may be irretrievable. Keep known gaps explicit and preserve independent recordings with their original provenance.

## Rehearse recovery

Use a disposable target with the intended schema, matched [database](database-backups.md), [media](media-transfers.md), configuration and keys. Keep real editorial writes and paid dispatch isolated. A failure to verify any identity stops the rehearsal. Retain the source unchanged. See [configuration recovery](configuration.md#recovery).

Use a synthetic producer with an independent record of issued identifiers and a known retention period. Have an observer outside the target record startup, service readiness, first attempt, first success, coverage and received identifiers. Reboot with discovery armed, then separately with a hike underway and a manual correction. Delay the database and restore connectivity. No manual service start, poll or re-arming counts as automatic recovery.

Compare committed records, protected edits, published state, distinct identifiers and statistics before and after each outage. Reconcile available records against the retained window and account separately for expired ones. Measure time to the first successful poll from archive retrieval. Report input size, host, timing, retries and missing evidence with the result.

Exercise Field at narrow and wide widths with synthetic failures. Assert the displayed state and time of the previous success. Make one scoped correction, restore a fresh copy and verify its value and source. Check keyboard focus, accessible names, simulated touch and contrast in the browser. Confirm that public views omit private diagnostics.

Physical-phone operation, human screen-reader use and manual marker contrast over rights-cleared terrain remain deferred. Record these separately if performed. Automated results cannot establish those experiences.

[Native recovery tests](../backend/tests/test_expedition_recovery.py), [scheduler and diagnosis tests](../backend/tests/test_poll_diagnostics.py), [replay checks](../backend/tests/test_operational_replay.py) and [Field interactions](../frontend/tests/specs/admin/FieldWorkspace.spec.tsx) cover repeatable parts of this exercise. Hardware, provider retention and sustained operation need separate evidence.
