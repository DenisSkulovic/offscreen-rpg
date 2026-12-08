# W6-10 | Proof

All NOT RUN at planning. Native gates use a disposable PostgreSQL 18 (`DB_TEST_ADMIN_URL`) and a disposable Redis with a dedicated ACL user. Unset means NOT RUN. Provider-free.

| Gate | Before | Content |
| --- | --- | --- |
| G01 source | Join | `@offscreen/story-play`, `@offscreen/api`, the Worker and `@offscreen/story-workbench-web`: build, typecheck, lint and unit or component tests; migrations tooling tests |
| G02 native (T07) | Join | The cases below |
| G03 browser | W6-11 T01/T04 | DWB §10 "Live and browser"; share the explicit ordinary and opt-in Workbench profile / N03 receipt, metadata portion independent of held exact-body and preview cases. Native G02 revocation and audit witnesses stay mandatory. |

## G02 cases

**Authorization (DWB §10):**
- An ordinary owner of their own story without a designation gets 404.
- Two developers cannot inspect each other's non-designated stories.
- A designation revoked during a queued read or preview leads to the close.
- A stale cookie or tag is refused.
- A direct detail URL for a foreign attempt gets 404.
- A reference is shown only at its exact edition.
- A fixture containing a reasoning part never shows it.

**Deployment gate:**
- `production`, `staging` and unset, each with `DEV_INSPECTORS` set: the API and the Worker refuse to boot.
- Unset without `DEV_INSPECTORS`: the routes are 404 and there is no preview publish (spy).

**Audit:**
- One row per sensitive detail read and per delivered preview batch.
- Bounded at 5 batches/s.
- Audit unavailable means no disclosure, and the scripted step still completes.

**Revisions:**
- Concurrent working mutations.
- Revisions A/B/C with discard, move and remove, read exactly.
- A crash after commit before the optional capture shows a coverage gap, and the receipt stays authoritative.

**Diff:** an erased, corrupt or busy side, the 1 MiB / 200 ms bound, and an authored publication with no trace.

**Stream:**
- Replay after `Last-Event-ID`; initial and later replay-page audit commits before frames are available, audit failure yields no affected page, revoked session/designation between queued private frames closes; typed heartbeat reaches native EventSource without advancing cursor. Preview activation remains held.
- Malformed and foreign cursors reset.
- Preview never advances the cursor.
- A slow client is closed.
- A Redis restart triggers reconcile.
- A broker loss never changes the paid step's outcome.

**Launch:**
- An inspection opt-in outside `development-poc` is refused with no rows.
- A replayed launch makes no second designation.
- `hold` is refused for a non-inspector.
- `GET /api/dev/capabilities` answers `{inspect, hold}` for an allowlisted developer in `development-poc`, `{false, false}` for others there, and 404 in any other deployment; `/me` is byte-identical to W6-08's.
