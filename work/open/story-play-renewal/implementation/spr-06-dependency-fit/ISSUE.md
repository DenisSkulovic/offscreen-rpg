# SPR-06 | dependency fit

**State:** Done
Joined the renewal, merged to `main` in `e6c836bb8`; epic acceptance (built-result review, scripted journeys) pending.

**Standing:** planned 2026-12-18 from [dependency fit review 01](../../reviews/dependency-fit-01.md); before SPR-04. [Plan review 03](../../reviews/plan-review-03.md) asked for the revisions below.

**Outcome:** each need Story Play has of another unit is met by that unit's own requirement and interface, so Story Play carries no workaround for it: replay identity in Stories, deliverability and database-failure classification in Usage, a stated cross-unit lock order, trusted managed-collection reads and listing exclusion in Document Collections, a valid checked-in novelist, a workspace move in Agents, and one owner of the task queue. Story Play's side drops the workarounds each change removes.

**Kind:** requirements change in Stories, Usage, Document Collections, Storyteller and Agents (each subtask writes the statement in the owner's set and its specification test first), plus maintenance in Story Play against unchanged SP statements.

Each subtask works in its own package, writes the owner's statement and its failing specification test, builds it, and lists what Story Play can delete. T08 then removes Story Play's workarounds.

## T01 | Stories: creation intent is the caller's request (A1)

Stories' idempotency statement names the request fields that form a creation's intent: the title, the profile as the caller chose it (a named pin or the literal `default`), the reference collection ids, the origin pin and the creative settings. Resolved pins and editions are stored results of the creation, not part of its equality, so a later change to what `default` resolves to, or a stale experience, still replays the same story, and a different customization under the same key is `operation-conflict`. The current-membership check stays before any replay answer (STY: a removed member learns nothing). Stored receipts: no deployed environment holds a receipt, so this change is made before production and adds no intent versioning; Stories' invariant that stored receipts keep their answer applies to every later change. The API's creation route and the Stories web package keep sending what they send. A separate step adds the story's Library id to the admission capture read (A6). Tests first: default changed then replay is replayed; stale pin then replay is replayed; different customization is `operation-conflict`; removed member's replay is `not-available` with no story. Runs after SPR-03 T03's STY-4/STY-5 edits are joined (same section).

## T02a | Usage: deliverability of an open operation (A2)

A new statement and function: inside `financeTransaction`, with the operation still open, whether it is deliverable: no reserved or authorized attempt and no unacknowledged flag on any of its attempts (USG-56 answers one attempt; publication needs the operation). For a closed operation it answers as USG-34 `clearance` does; a missing operation is `absent`. The two never disagree on the same state; a test asserts that for every attempt state. Consumers: Story Play publication (SP-80, SP-82).

## T02b | Usage: what a database failure is (A3)

USG-44 gains the sentence that a database failure is an error carrying a PostgreSQL SQLSTATE (a five-character `code` on an error that also has the driver's `severity`), found on the error or its `cause` chain; every other thrown error propagates unchanged. No `instanceof` on the driver class (duplicate copies). Tests against the disposable PostgreSQL: a lock timeout (`55P03`) and a unique violation (`23505`) are `transaction_failed`; a thrown `{ code: 'invalid_input' }` and a Node `ERR_*` error propagate. Consumers to recheck: the API and Worker call sites of `financeTransaction`, listed in the handoff.

## T03 | the cross-unit lock order (A5)

One system statement in `docs/system/` states the order across units: Usage's advisory lock (only for a finance transaction), Stories' story root, Stories' member and profile rows, Story Play's rows, Document Collections' managed-collection rows, then Usage's rows; source (reference) collections are read, never locked, by Story Play. Stories' and Usage's sets and SP-176 cite it instead of each stating a partial order. A requirements change in a system document: it is approved with this plan.

## T04 | Document Collections: trusted managed reads and listing exclusion (A6, A7)

A trusted read, for the trusted composer only and inside the caller's transaction, of a managed collection's current edition (DC-35's refusal of ordinary operations stays unchanged), and document history in the caller's transaction like the other as-of reads; DC-40 listing takes the exclusion set DC-88's search already takes, so a withheld document is neither listed nor counted in any count the listing returns (SP-96); the history read returns DC-45 document and version ids. A story's withheld set beyond DC-88's 5,000-id cap is refused, not truncated. Requirements: DC-35, DC-40, DC-88, new statements.

## T05 | Storyteller: profile pin and a valid novelist (A6, A8)

Regenerate the novelist manifest's skill digests; add a check that every checked-in manifest matches its skill tree, run by the profile package's tests; add a read that resolves (profile, revision) to a pin. Requirements: the Storyteller set's built-in profile statements.

## T06 | Agents: workspace move (A10)

AGT-58 binds a move tool beside write, edit and delete (SP-54 requires move): first confirm whether Mastra's workspace exposes one; if it has only the filesystem's `moveFile`, Agents builds the thin tool on it. A move is one mutating call with one AGT-44 effect key.

## T07 | one owner of the task queue (A11)

The Worker's configuration owns the queue name; Story Play's `STORY_PLAY_TASK_QUEUE` leaves E1-INTERFACE.

## T08 | Story Play drops the workarounds (after T01 to T07)

In order, one developer: (a) start and replay: delete the earlier-request rebuild and the stale-pin decision, pass Stories' `profile` (`default` or a pin) and collection ids, and add the spec case that a prompt start with the default profile replays after the default changes (T01 could not publish the built-in novelist in Stories' tests) (A1); (a2) a prepared start whose experience pin no longer resolves still replays or conflicts (SP-22): Stories' `readCreation` (STY-4) takes the caller's request and answers `replayed` with the story, `conflict` or `none`, comparing intent without resolution, and Story Play asks it before resolving the experience; (b) publication: check deliverability before writing and delete the write-close-roll-back loop, remove the no-`code` constraint, encode texts before the transaction (A2, A3, A4); (c) Library reads: use Document Collections' and Storyteller's reads instead of their tables, pass the spoiler ids to listing and build the cursor from the last returned item (H2 of the SPR-03 result review: a withheld document's path must never be a cursor), and take DC-45 version identities (A6, A7, B3); (c2) Stories reads and membership: the harness's `addMember` writes `story_member` directly because Stories has no operation that adds a member; Stories' requirements say how a member joins (find the product statement) and Stories provides that operation, which the harness uses; `reads/story.ts` and `reads/passages.ts` still read Stories' `story` and `story_member` tables for titles, existence and the story list; Stories provides those reads (its set gains the statements) and Story Play uses them; `readStory`'s partial view catches only a dependency's unavailability, never any error; (d) harness: delete the digest patches and use Entitlements' and Usage's operations instead of raw writes (A8, A9). Story Play's tool names follow Agents' bindings, with the turn id equal to the attempt id (A10). The old code's own `move_file` and the filter in `src/writing/compose.ts` that hides Agents' `move_file` and `grep` go with the old code (SPR-05); the renewal binds Agents' `move_file` (`source`, `destination`). Requirement edits in Story Play: SP-176 cites T03's statement; SP-37 and SP-91 say that one held or sealed live attempt keeps every other live step `writer_busy` until it ends (B1, USG-50); the Library-read call shapes change with B3. The spec tests change only for those statements and shapes.

**T02a, T02b, T05, T06 joined:** `d13266cc8` (Usage USG-58, USG-44), `b1f4ad6fb` (Storyteller STL-4, STL-5, regenerated manifests and starter digest), `594a6eece` (Agents `move_file`). Consumers checked: Admin unit 39/39; the old Story Play publication followed USG-44 on the SPR-03 branch (`9142d5295`). Open: keeping the formatter off digested Storyteller content needs a tooling issue (`.prettierignore` is a protected control).

**T01, T03, T04, T07 joined:** `8ac26dbe2` (Collections DC-98..100), `170d3dcd6` (lock order, task queue owner), `9769da55a` (Stories: intent as the caller's request, `libraryId` in the capture). The old `launch.ts` now adopts each reference's current edition (it retires in SPR-05).

**T08 (a):** `1062bf5b3` on `change/spr-06-story-play`: the earlier-request rebuild, the direct Storyteller and Collections table reads and the stale-pin decision deleted; the default-changed replay case added; spec integration 40 pass.

**T08 (a2), (b), (c):** `5bc473f01`, `f3158390a`, `2106f2f9d` (Stories `readCreation` compares the caller's request exactly; the prepared intent records the customization as sent and Stories applies the experience's defaults), `62ce3439e` (deliverability before writing, text encoded before the lock), `a2a1d7538` (Library reads through Document Collections and Stories' capture; masked listing; version ids). Spec integration 42 pass; the new Library and publication cases wait on SPR-04's harness members.

**T08 (d):** `7a4a7a15e` (SP-37, SP-91; each case ends the live operation it left open), `17ceadda8` (novelist published as checked in; Entitlements and Usage operations instead of raw writes). Spec integration 44 pass. Story Play's tool names following Agents' bindings, `move_file` and the turn id equal to the attempt id move to SPR-04 T01, which builds the attempt runner that binds them; the spec's `workspace_*` names and `{from, to}` change with it.

**T08 (c2):** `283707310` (Stories STY-6 `readStoryTitle`), `908918089` (titles and the story list through Stories, with Stories' paging; the story view's reason fails on a failed dependency instead of hiding it), `6f166d72b` (that case faults the file's own database). Membership: the product allows one participant per story now and holds invitations ([vision](../../../../../docs/product/foundations/vision.md), Stories' Participation section), so Stories has no add-member operation and the harness's `addMember` stays as test-only setup of a second member.

**Verification at `6f166d72b`:** Stories unit 53, PostgreSQL 38; Usage unit 19, PostgreSQL 58; Document Collections unit 198, PostgreSQL 137; Storyteller unit 40, PostgreSQL 49; Agents 104; Story Play typecheck, legacy unit 437/437, spec integration 44 pass, 164 waiting on SPR-04's harness members (none for another cause), 2 todo; API typecheck PASS; Web typecheck fails only on Next's generated `PageProps` (same 6 errors on the integration branch); `pnpm check:structure` PASS.

**Review 01 fixes:** H2 and M2 `b8c62d055`, `e8431b719` (Document Collections DC-101 `adoptCurrentEdition`; Stories compares creation with one rule, the prepared intent carries the `recommended` profile choice); H1 `ae5a1b9f0`, `0c9a5c11e` (Usage USG-59 `liveHeld`; the story view shows `writer_busy`); M1 `62b08734e` (lifetime spoiler mask through DC-100, at most 5,000 per Library, `spoiler-limit`); L1 in M1's rule; L2 `839479548` (`deliverability` answers `closed`). L3 is open (a plain Library-id read).

**Verification at the join (`5a9fb57e5`):** Stories unit 53, PostgreSQL 39; Usage 20, 58; Document Collections 198, 138; Storyteller 40, 49; Story Play typecheck, legacy unit 437/437, spec integration 44 pass with all 167 failures the harness's not-built members (SPR-04); `pnpm check:structure` PASS.

**Order:** round 1 T02a, T02b, T04, T05, T06, T07 (two heavy at a time); T03 then T01 (both touch the Stories set; T01 after SPR-03 joins); then T08.
