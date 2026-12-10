# Wave IV | Focused re-defense 01 (WIV-H01/H02 only)

**Standing:** one independent read-only reviewer, 2026-12-04. Fresh context, not the author context. Its scope was only WIV-H01 and WIV-H02 as corrected at candidate `91571df22a99c718ad0eacb8b8f589dadf85b47c`. It is not owner acceptance. The original candidate `94dd32a2a` and [review 01](portfolio-review-01.md) are preserved.

**Verdict: DEFENDED WITH CONDITIONS.** No Critical findings.

## Reviewer findings

| ID | Severity | Finding | Evidence |
| --- | --- | --- | --- |
| H01 | — | **DEFENDED.** The tuple comes from server-supplied Activity `Info`, so a caller cannot forge it. `firstExecutionRunId` exists only in `WorkflowInfo`, so dropping it is correct. `historySize` and `continueAsNewSuggested` make the budget rule implementable. A reset before `open` gets `existing`. A reset after `open` presents a new Run ID and is refused. D7(b)–(e) cover a foreign execution, a replacement Run, missing metadata and input-supplied identity. No path to spend authority was found. | `@temporalio/activity@1.24.0` `lib/index.d.ts` 169–178; `@temporalio/workflow@1.24.0` `lib/interfaces.d.ts` 85, 94, 122 |
| H02 | — | **DEFENDED WITH CONDITIONS C1 and C2.** Parent-held authority, distinct forked identities, forced replay by a new process, assertions on stable fields, a sound D5 (`SIGKILL` plus heartbeat timeout plus `maximumAttempts: 1`), and D4 fed from captured histories. | `@temporalio/worker@1.24.0` `lib/worker-options.d.ts` 38, 351; `worker.d.ts` 289 |
| C1 | High as written | **Graceful shutdown cancels the held D3 tool Activity.** `shutdownGraceTime` defaults to 0, after which in-flight Activities are cancelled, so releasing B1 afterwards cannot produce `ActivityTaskCompleted` with identity A. Fix: `shutdownGraceTime` longer than the B1 hold. | `worker-options.d.ts` 132–140 (the custodian re-read it and confirmed) |
| C2 | Medium | **No acknowledgment that A has stopped polling** before B1 is released, so A could take the next Workflow task from its cache. Fix: A reports `draining` over IPC, and the parent releases B1 only after that. | record §5 D3 |
| N1 | Medium | D5 needs the write Activity to declare `heartbeatTimeout` and heartbeat. Barrier holds must stay inside the Activity timeouts. | record §5 D5 |
| N2 | Low | `Info.workflowNamespace` is deprecated in favor of the required `Info.namespace`. Name the field that is read. | `activity/lib/index.d.ts` 174–178, 244 |
| N3 | Low | D7(c) must give the replacement Run the original `operationRef`, otherwise it passes vacuously. | record §5 D7 |

**The reviewer did not verify:**

- the `unshare` plus `ip link set lo up` path (the custodian probed it on this host on 2026-12-04; it was not re-run independently);
- Temporal CLI 1.10.1 under `env -i`;
- the runtime ordering of core shutdown against the sticky queue;
- proto event attribute names;
- the AGT §8 and backlog text beyond the record's citations.

## Custodian disposition (same day)

C1, C2 and N1–N3 are recorded in record §5 (D3, D5, D7 and specimen constraint 3), §12.3, and the [AGF-06](https://github.com/DenisSkulovic/offscreen-rpg/blob/a8a523cfecdf834abf7eddf001c7cab54de4246d/work/changes/open/agent-foundation/agf-06-durable-specimen/CHANGE.md) source map and tasks. Each is a specimen mechanics clarification within the defended architecture; none changes ownership. The reviewer's "not verified" items stay as AGF-06 A6-G00/G01 obligations.

**Remaining:** owner acceptance of the corrected E1-B clauses, plus EG-2 and EG-3.
