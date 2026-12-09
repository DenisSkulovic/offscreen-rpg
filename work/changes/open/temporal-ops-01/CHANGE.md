# TEMPORAL-OPS-01 | Temporal useful to human operators

**State: CONSTRUCTION CANDIDATE SUPERSEDED (partial, 2026-12-09).** Branch `change/temporal-ops-01-operator-visibility`, proof table and evidence below are **preserved**. The prior combined join candidate is superseded for **generation-step overlap**; [SPG-D01](https://github.com/DenisSkulovic/offscreen-rpg/blob/design/story-play-generation-step/work/changes/open/story-play-generation-step/README.md) owns that overlap under owner-ratified planning (`8b7208fd99d44caf1ff12c040bba083968975122`). Independent review receipts for the superseded combined candidate are historical, not a join authorization. Non-overlapping capabilities remain outstanding (see [Supersession](#spg-d01-supersession-2026-12-09)). Not joined.

## Authority

Owner commission 2026-12-08. Inspected baseline `main` `9cf2a3c88d75551661d284a71afd9b0bfea30b25`. Branch `change/temporal-ops-01-operator-visibility`, worktree `/home/dskul/projects/offscreen-rpg-temporal-ops-01`. Extends the GAME-OBS-03 activity report, on `main` at `cb35cdfbe`; `main` `e534f856e` is merged into this branch. Observed integration at supersession record: `main` `d451115475a97449c3948ff8f68ba9356891cf6d`. Target `main` after a future rescoped review and commission, reconciled against SPG-D01 construction.

## Outcome

- Attempt executions carry four Search Attributes; paid and tool Activities carry a one-line summary. A `patched` marker keeps earlier histories replayable.
- `pnpm dev:codec` decodes this checkout's payloads for its own Temporal UI.
- Worker activity records carry execution identity, story records, result codes and step settlement.

`pnpm dev` and `pnpm dev:scripted` with story play configured now stop before starting the API if Redis, Temporal or object storage is not healthy, because registration comes first; before, the Worker alone failed in the background.

Operation: [runbook](../../../../docs/runbooks/development.md#reading-story-executions-in-the-temporal-ui). Contracts: [Story Play](../../../../packages/domain/story-play/README.md#temporal-visibility). `abandon` now returns the close result it already computed; Activity types, IDs, retries, financial writes and recovery are otherwise unchanged. No new dependency.

## For the reviewer: the decoder's trust boundary

Neither existing operator authentication fits: local Admin grants account allowance operations, and developer inspection is per designated story, audited and bound to the web application. Reusing either would widen what it means. The decoder instead trusts a one-run link printed to whoever started it, who must be able to read the checkout's payload key file. Consequence: that person reads every story in the namespace, without the inspection designation or access log. Reject this if decoding must go through the application's accounts.

## Proof

| Check | Result |
| --- | --- |
| Story Play unit tests | PASS (358/358) |
| Temporal payloads unit tests, including the codec server's refusals | PASS (16/16) |
| `turbo run build typecheck test` for Worker, API and their dependencies | PASS (API 80/80, Worker 22/22) |
| Development launcher, configuration and Compose tests (stubbed Docker) | PASS (96/96) |
| `pnpm lint:deps` | PASS (0 errors) |
| ESLint on changed folders | Two errors in `writing/steps/settle.ts`, unchanged by this Change |
| `temporal-codec-server.mjs` with throwaway settings | Starts on loopback; signed-in 200, unsigned 401 |
| Durable integration suites (disposable PostgreSQL 18, Temporal CLI 1.10.1) | PASS (17/17), with outcome, filter and summary assertions |
| Baseline-workflow histories replayed by the new Workflow (published, held, publish failure, bind refusal) | PASS; throwaway case, not committed |
| An execution started by a baseline Worker finished by the new one | PASS, no failed Workflow task |
| Negative control: the same replay with the patch guard forced on | Rejected, `DeterminismViolationError` |
| Temporal UI 2.56.4 in Chromium | Filters, columns, summaries; inline and claim-check decode 200 when signed in, 401 otherwise |
| The owner's own histories and running development stack | NOT RUN (untouched) |
| `pnpm dev`, `pnpm dev:codec` and the registration step against a real checkout | NOT RUN |
| Browser end-to-end suite | NOT RUN |

Evidence: [list by outcome](evidence/list-by-outcome.png), [timeline summaries](evidence/timeline-summaries.png), [decoded claim-check input](evidence/decoded-claim-check.png). Specimen data only.

## Reconciliation frequency (measured, unchanged)

One scheduled run is 11 events, 1.4 KB of history: about 1,440 runs, 16,000 events and 2 MB a day, bounded by the development namespace's 24-hour retention.

| Pass (disposable local database and server) | Median |
| --- | --- |
| Idle, empty database | 2 ms |
| 20 lost starts started | 64–81 ms |
| 20 open executions described | 31–33 ms |
| Same, with 10,000 finished stories | 44–52 ms |
| Same, with 100,000 finished stories | 97 ms |

**Keep 60 seconds.** A lost start waits at most about 90 seconds (30-second grace plus one interval); a longer interval lengthens a player's stall in proportion. The cost does not come from the cadence: four of the five selections are served by partial indexes (under 1 ms at 200,000 attempts), while `dueOpeningsQuery` scans every admission and foundation publication each pass (11 ms at 10,000 stories, 63 ms and about 68,000 buffers at 100,000).

## Limits

- **Medium:** `dueOpeningsQuery` grows with all stories ever. Needs its own bounded access path (a schema decision), not a slower schedule.
- **Medium:** an environment other than local development must register the four Search Attributes before running this code, or attempt starts are refused. No deployment path does so yet.
- **Medium, needs the GAME-OBS-04 owner:** that candidate (`96f799698`) keeps only `activity`, `durationMs` and `failureCode` on activity records and knows no `activity settled`. Joined as it stands, the identity, outcome and settlement fields appear in the Worker's stdout but not in Loki. Whichever joins second must admit and validate them in `infra/platform/observability/dev/collector.yaml`.
- **Low:** outcome is not updated after the execution closes.
- **Low:** step summaries need the decoder to be readable, because the SDK encrypts them.

## SPG-D01 supersession (2026-12-09)

Owner direction: ratify [SPG-D01](https://github.com/DenisSkulovic/offscreen-rpg/blob/design/story-play-generation-step/work/designs/open/story-play-generation-step/README.md) at defended candidate `8b7208fd99d44caf1ff12c040bba083968975122`; authorize SPG implementation planning only (no construction commission, no expanded decoder permissions, no live spending from that ratification).

**Superseded for future join (overlap only):** `writing/steps/settlement-report.ts`, settlement-report wiring in `writing/steps/generate-step.ts`, and overlapping durable-test/workflow edits that exist only to host generation-step settlement reporting on this branch. SPG-D01 construction must realize equivalent sanitized settlement diagnostics from the authoritative settlement and H04 qualification, not a second authority.

**Explicitly outstanding on TEMPORAL-OPS-01 (non-overlapping intended capabilities):** four attempt Search Attributes and Activity one-line Temporal summaries; replay `patched` marker; local `pnpm dev:codec`, `temporal-codec-server.mjs` and the decoder trust boundary in §“For the reviewer”; development registration health gate before API start; `abandon` return shape; reconciliation cadence assessment; GAME-OBS-03 visibility extensions and GAME-OBS-04 collector coordination; Worker activity identity/outcome logging outside the superseded settlement-report path.

**Preserved unchanged:** this branch tip (`336eb6d3856c826b56b2ac06a2a9607167ae8815`), worktree, proof table, PNG evidence and negative controls above. No destructive Git operations. A successor TEMPORAL-OPS packet rebases on current `main` and reconciles with joined SPG-D01 source rather than resurrecting the superseded combined candidate.
