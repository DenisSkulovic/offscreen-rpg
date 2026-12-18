# SPR-06 | dependency fit

**Standing:** planned 2026-12-18 from [dependency fit review 01](../../reviews/dependency-fit-01.md); before SPR-04. Plan review pending.

**Outcome:** each need Story Play has of another unit is met by that unit's own requirement and interface, so Story Play carries no workaround for it: replay identity in Stories, deliverability and database-failure classification in Usage, a stated cross-unit lock order, trusted managed-collection reads and listing exclusion in Document Collections, a valid checked-in novelist, a workspace move in Agents, and one owner of the task queue. Story Play's side drops the workarounds each change removes.

**Kind:** requirements change in Stories, Usage, Document Collections, Storyteller and Agents (each subtask writes the statement in the owner's set and its specification test first), plus maintenance in Story Play against unchanged SP statements.

Each subtask works in its own package, writes the owner's statement and its failing specification test, builds it, and lists what Story Play can delete. T08 then removes Story Play's workarounds.

## T01 | Stories: creation intent is the caller's request (A1)

Stories' idempotency statement defines a creation's intent as the request the caller sent (profile named or default, reference collection ids, origin pin, creative settings); resolved pins and editions are stored results of the creation, not part of its equality. Replay is decided before resolution, so a stale experience or profile still replays the same story, and a different customization under the same key is `operation-conflict`. Stories also returns the story's Library id in its capture read (A6). Requirements: STY idempotency and capture statements; SP-16, SP-22.

## T02 | Usage: deliverability and database failures (A2, A3)

A statement and function answering, inside `financeTransaction` and with the operation still open, whether the operation is deliverable (no reserved or authorized attempt, no unacknowledged flag), so a consumer checks before writing; USG-34 `clearance` stays for closed operations. USG-44 classifies a database failure by the PostgreSQL driver's error type and SQLSTATE, not by any `code` property; every other thrown error propagates. Requirements: USG-34, USG-44, new statement; SP-80, SP-82.

## T03 | the cross-unit lock order (A5)

The order Story Play builds (Usage's advisory lock, Stories' story root, Story Play's rows, Document Collections' managed rows, Usage's rows) is stated once by its owner: Stories' serialized-changes policy names where the Usage lock and managed rows sit, and SP-176 cites it. Documentation only.

## T04 | Document Collections: trusted managed reads and listing exclusion (A6, A7)

A trusted read of a managed collection's current edition, and document history in the caller's transaction like the other as-of reads; DC-40 listing takes the exclusion set DC-88's search already takes, so a withheld document is neither listed nor counted (SP-96). Requirements: DC-35, DC-40, DC-88, new statements.

## T05 | Storyteller: profile pin and a valid novelist (A6, A8)

Regenerate the novelist manifest's skill digests; add a check that every checked-in manifest matches its skill tree, run by the profile package's tests; add a read that resolves (profile, revision) to a pin. Requirements: the Storyteller set's built-in profile statements.

## T06 | Agents: workspace move (A10)

AGT-58 binds a move tool beside write, edit and delete (SP-54 requires move). Story Play's tool names follow Agents' bindings and its effect key is AGT-44's, with the turn id equal to the attempt id.

## T07 | one owner of the task queue (A11)

The Worker's configuration owns the queue name; Story Play's `STORY_PLAY_TASK_QUEUE` leaves E1-INTERFACE.

## T08 | Story Play drops the workarounds (A1 to A9, E1, B3)

After T01 to T07: delete the earlier-request rebuild and stale-pin decision (A1); check deliverability before publishing and remove the write-close-roll-back loop (A2); remove the no-`code` constraint (A3); encode texts before the transaction (A4); replace direct reads of other units' tables with their reads (A6); pass spoiler ids to listing (A7); delete the harness digest patches (A8) and its raw writes where an operation exists (A9); make erasure a cancellation request that SPR-04's cancellation path ends and closes (E1, SP-131); use Document Collections' version identities in the Library reads (B3). Requirements: unchanged SP statements; the spec tests do not change except the call shapes B3 changes.

**Not decided here:** Usage's single advisory lock (A4) stays: every operation checks the platform-wide limit, so any correct design serializes on the platform totals; the fix is keeping non-financial work out of the lock (T08). The caller of `eraseStory` (B2) is the participant data lifecycle's open gap, recorded in the Stories set.
