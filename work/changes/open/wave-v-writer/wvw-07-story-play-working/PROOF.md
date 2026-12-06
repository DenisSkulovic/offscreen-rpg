# WVW-07 | Proof

All NOT RUN at planning.

| Gate | Before | Content |
| --- | --- | --- |
| G01 source | Join | Package build, typecheck and test; module-graph shows no new violation; db-migrations and db tests; `exports` shows only `.` and `./db` |
| Admission and replay native | Group acceptance | Two connections send identical launch commands: one story, admission, attempt and receipt, and both callers get the same receipt (including through the Stories `replayed` path). A different intent under the same key gets `operation-conflict`. CHECK refusals: base 0 with `opening`, a `base_kind` mismatch, `opening_policy` on a continuation. A prepared-opening admission creates no attempt. One live attempt per admission |
| WSP-Q1 native | Same | CAS race; fence after replacement; lost acknowledgement resolved from the receipt; intent mismatch held; read-your-writes; tombstone masking; a move keeps the id; path reuse after removal and discard; fresh id at a reused path; token uniqueness after discard and recreate; stale base read refused |
| Working revisions and content | Same | Each mutation appends exactly one revision in its own transaction. Revisions survive settlement. A body is stored once per story digest. `eraseContent` leaves an honest gap for every referencing revision and effect. A re-insert of an erased digest stays erased. `class` is never downgraded |
| Effect records | Same | One effect row per invoked operation, with ordinals contiguous and in commit order under concurrent research-style writers. Reads record served observations. A refusal records no receipt |
| FND-Q1 / FND-Q2 / WSP-Q2 | Same | No host or absolute path; CAS between read and write; each provider error maps to its class |
| FND-Q5 (in-process part) | Same | Two runtimes with separate pools and trackers. The cross-Activity part is held for step 5 |
| AUTHZ-Q1, R1-10, R3 | Same | Per-provider negatives; read and revocation serialization on two connections; `resolveWorkingEffect` after sealing; R1-1 removal capture; R1-2 discard token; ranking an 8 MiB working body |
| Grep bounds | Same | The README grep-safety cases on the pinned Node runtime, plus: one slow SQL page is cancelled by the remaining-deadline `statement_timeout`; abort cancels an in-flight page query; no row lock is held while the worker matches (a concurrent write fence acquires the attempt during matching) |
| Read and lock concurrency | Same | Two connections: a continuation admission racing a publication of its base either admits over the new head or is refused cleanly (no constraint error); a multi-page grep with a concurrent rename between pages returns neither a duplicate nor a miss; concurrent reads do not block each other; a seal proceeds while a grep is matching; a revocation waits at most one statement; a fence failure at the effect transaction returns `denied` and no result; FK inserts referencing the attempt are not blocked by the fence |
| Content class and erasure edges | Same | An `optional` digest is upgraded by an authoritative reference; a write of an erased digest is refused `content-erased`; a read of an erased body returns `content-erased`; erasing a premise digest leaves the command receipt replay equal |
