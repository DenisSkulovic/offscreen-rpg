# WVW-07 | Proof

Gates are as planned; results are in the construction receipt below.

| Gate | Before | Content |
| --- | --- | --- |
| G01 source | Join | Package build, typecheck and test; module-graph shows no new violation; db-migrations and db tests; `exports` shows only `.` and `./db` |
| Admission and replay native | Group acceptance | Launch and retry branches. A retry admission concurrent with Stories `removeMember` or `setCapabilities` on the same story completes or refuses without a deadlock (no 40P01). Two connections send identical launch commands: one story, admission, attempt and receipt, and both callers get the same receipt (including through the Stories `replayed` path). A different intent under the same key gets `operation-conflict`. CHECK refusals by raw insert: base 0 with `opening`, a `base_kind` mismatch, `opening_policy` on a continuation. A content row lock taken as `game_runtime` succeeds (the column grant; no 42501), and `game_runtime` cannot `DELETE` a content row. A prepared-opening admission creates no attempt. One live attempt per admission |
| WSP-Q1 native | Same | CAS race; fence after replacement; lost acknowledgement resolved from the receipt; intent mismatch held; read-your-writes; tombstone masking; a move keeps the id; path reuse after removal and discard; fresh id at a reused path; token uniqueness after discard and recreate; stale base read refused |
| Working revisions and content | Same | Each mutation appends exactly one revision in its own transaction. Revisions survive settlement. A body is stored once per story digest. `eraseContent` leaves an honest gap for every referencing revision and effect. A re-insert of an erased digest stays erased. `class` is never downgraded |
| STOR-Q2 (Story Play erasure) native | Same | Writers and erasure of one story never overlap: an erasure waits for an in-flight shared holder; shared holders do not block each other; erasures of one story serialize; a read during an erasure sees either the prior text or an honest gap, never a torn chain; three connections (effect transaction, erasure, revocation) never deadlock; `eraseContent` is not reachable from a lock-holding transaction (asserted by its own-transaction entry); re-encode honours the class rule, K and the `chain_bytes` fallback; an I-1 checker query runs after every step. Erasure of a base with live dependents re-encodes each against its base or as a full frame, tombstones the target with no base, and keeps stored `depth`/`chain_bytes` as upper bounds; at most K re-encodes, with the work measured on 8 MiB and ordinary documents. Two connections: two concurrent erasures of a base and its dependent finish without deadlock; a multi-row writer racing an erasure of one of its bases falls back to a full frame or completes first, with I-1 holding after both; an erasure across several attempts locks them in id order; erasure is a no-op on an already-erased digest |
| STOR-Q1 / STOR-Q3 (Story Play parts) native | Same | Parentless full-frame capture cost; overlay grep decode cost inside `GREP_DEADLINE_MS`; a corrupted payload, a wrong digest or a missing base reads `corrupt` with nothing substituted; `CodecBusyError` maps to `busy`; upgrade of a delta on an optional base re-encodes it as a full frame; the conflict path never writes bytes into an erased row; idempotent replay of a write |
| Effect records | Same | One effect row per invoked operation, with ordinals contiguous and in commit order under concurrent research-style writers. Reads record served observations. A refusal records no receipt |
| FND-Q1 / FND-Q2 / WSP-Q2 | Same | No host or absolute path; CAS between read and write; each provider error maps to its class |
| FND-Q5 (in-process part) | Same | Two runtimes with separate pools and trackers. The cross-Activity part is held for step 5 |
| AUTHZ-Q1, R1-10, R3 | Same | Per-provider negatives; read and revocation serialization on two connections; `resolveWorkingEffect` after sealing; R1-1 removal capture; R1-2 discard token; ranking an 8 MiB working body |
| Grep bounds | Same | The README grep-safety cases on the pinned Node runtime, plus: one slow SQL page is cancelled by the remaining-deadline `statement_timeout`; abort cancels an in-flight page query; no row lock is held while the worker matches (a concurrent write fence acquires the attempt during matching) |
| Read and lock concurrency | Same | Two connections: a multi-page grep with a concurrent rename or Collections prune between pages returns neither a duplicate nor a miss (one `REPEATABLE READ` snapshot); a revocation committed during a grep makes its effect transaction return `denied` and no result; concurrent reads do not block each other; a seal proceeds while a grep is matching; a revocation waits at most one statement; a fence failure at the effect transaction returns `denied` and no result; FK inserts referencing the attempt are not blocked by the fence |
| Content class and erasure edges | Same | An `optional` digest is upgraded by an authoritative reference; a write of an erased digest is refused `content-erased`; a read of an erased body returns `content-erased`; erasing a premise digest leaves the command receipt replay equal |

## Construction receipt (2026-12-06)

Candidate `change/wvw-07-story-play-working`, from `implementation/domain-wave-v` `33affa4b5`. Native runs used one disposable PostgreSQL 18.7 instance on loopback, serially.

| Gate | Result |
| --- | --- |
| G01 source | PASS. Builds and typecheck; unit: story-play 55, stories 19, document-collections 168, db 45, db-migrations 12 + 11, agents 120, all passing. ESLint clean on every touched package; the repository-wide lint and module-graph failures are identical to the baseline `33affa4b5`. `exports` are `.` and `./db` only. |
| Admission and replay native | PASS (admission 15, privileges 5) |
| WSP-Q1, working revisions, FND-Q1/Q2/WSP-Q2 native | PASS (working 14) |
| Content, STOR-Q1/Q3 (Story Play parts), content class and erasure edges | PASS (content 10, corrections 5) |
| STOR-Q2 (Story Play erasure) native | PASS (erasure 13; I-1 checked after every step) |
| Effect records | Partly: one effect row per operation and refusal, and contiguous ordinals under the attempt lock, PASS in the corrections suite. Concurrent research-style writers: NOT RUN |
| Grep bounds | Unit PASS (deadline, abort, semaphore, catastrophic pattern, worker smoke). Native slow-page cancellation, abort of an in-flight page and no-row-lock-while-matching: NOT RUN |
| Read and lock concurrency; FND-Q5 (in-process); AUTHZ-Q1, R1-10, R3 | NOT RUN |

Native total: 61/61. The rows marked NOT RUN are due at group acceptance and run in the WVW-08/09 window; they are not waived.

**Defects found by the native proof and fixed:** an admission `member_id` FK blocked Stories `removeMember` (dropped; the value stays as the historical member); admission now refuses anything other than READ COMMITTED before any lock; Stories member and configuration administration take the story root `FOR NO KEY UPDATE`, which removed a 40P01 between a writer, an erasure and a revocation.

**Review:** independent review of `af29786fa` ACCEPT; corrections M1–M3, L2–L7 and the deadlock fix applied; focused confirmation of `b06ec15c3` CONFIRMED. Deferred with owners: L1 (Collections grep applies one cumulative deadline across pages when a caller passes limits; Collections owner to acknowledge); L8 (WVW-08 publication takes the shared content scope lock before the story root); `discard.ts` repeats the provider's private mutation shell (maintenance only); `EffectStatus` has no `failed`, so a corrupt refusal is stored `recoverable` while the tool reports `failed` (WVW-08, before settlement reads effect status); a full-frame write over a corrupt base raises no signal (observability, WVW-09); grep re-records a refusal before closing its matcher (Low).

**Capacity:** erasing a base re-encodes each live dependent: 2.4 ms per ordinary dependent, 260–560 ms per 8 MiB dependent, so about 4–9 s at K = 16 under the story's exclusive content scope lock. Recorded for the STOR-Q1 qualification.

**Stories owner review at join:** exports `lockStoryRoot` and `readCurrentParticipant`, and the `FOR NO KEY UPDATE` root lock in `members.ts` and `save-configuration.ts`.
