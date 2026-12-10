# WVW-09 | Joint provider-free qualification with a scripted model

**State: DONE at source scope (2026-12-07).** Joint native qualification PASSED at `d26ae73e8`: story-play `test:integration` 147/147 (0 fail, 0 skipped), on Node 24.19.0, serial, disposable PostgreSQL 18.7. Independent source review of the correction scope: ACCEPT, no Critical or High findings. Joined on `implementation/domain-wave-v` (2026-12-07). Not passed and not waived: WVW-10 G03/STOR-Q1 and G04/STOR-Q4 (acceptance lead), group acceptance, activation. Receipt in [PROOF](VERIFICATION.md). [Group](../../../../open/domain-capabilities/implementation/EPIC.md). Branch `change/wvw-09-joint-qualification`. Depends on WVW-08. Candidate §5 item 5.

**Outcome.** One native integration suite, `packages/domain/story-play/test/integration/writer-joint.integration.ts`, proves the complete WVW-07/08 boundary on one disposable PostgreSQL cluster, with no egress.
- All migrations are applied through `applyMigrations`.
- Each run creates its own stories, profiles, skills and reference collections through the real package APIs.
- Admissions go through `admitInTransaction` and publications through the internal bodies, both by relative test import (PD-2). Nothing is activated.

## Scenario A: generated lifecycle

- **Fixtures** (real APIs): a reference collection with an edition; a published fixture skill; a profile; a story created by a launch command with `opening_policy = hold`.
- **Initialization** (base 0). The scripted model acts only through `runWriterTurn` and the real bindings. It:
  - lists `/reference/lore` and greps it with the Story Play `grep` tool;
  - loads the skill;
  - creates `/story/characters/a.md`, `/story/places/b.md` and `/story/plans/c.md`, plus a scratch note;
  - calls `submit_proposal` alone with `{changes, privateRetain: ['/scratch/idea.md']}`.

  The seal ends the turn. `publishGenerated` then creates the **foundation at sequence 1** (no ordinal, no intentions).
- **Opening** (base 1, `foundation` base). After the foundation, an `opening-start` command admits the opening through `admitInTransaction` (the WVW-08 T04b branch). The model writes a passage file and submits `{passage, changes, offeredIntentions}`. This publishes **passage ordinal 1 at sequence 2**.
- **Continuation 1** (base 2, choosing option 1):
  - reads `a.md` and edits it;
  - a concurrent fixture write is refused as `read-required` (stale-read protection at the bound-tool boundary), so the model re-reads and edits. Provider-level CAS stays in the native working tests;
  - renames `b.md`;
  - publishes at sequence 3, ordinal 2.
- **Continuation 2.** All of these happen before any successful submission:
  1. reads the retained draft at `/drafts/scratch/idea.md` (the original scratch path; the draft UUID is used only by `releaseDrafts`) and writes its text into `/story/…`;
  2. tries to edit an earlier passage document and gets the `published-passage` refusal;
  3. submits with a scratch path and gets a recoverable refusal;
  4. sends a mixed `submit_proposal` + `write_file` batch, which is `submission-not-alone`, and nothing executes;
  5. submits the corrected proposal, including `releaseDrafts`, and it is sealed.

  `generateStep` is not called again, and a later provider write is fenced. The attempt publishes at sequence 4.
- **Continuation 3:**
  - removes `c.md` and creates a new document at the same path;
  - discards one other change;
  - submits both `{removed}` and `{path}`;
  - a simulated lost seal acknowledgement is resolved with `resolveWorkingEffect`;
  - publishes;
  - after a competing fixture edition, a replay still returns the same publication.
- **Failure identity:** an attempt marked `failed_known`, then a retry command, gives a new attempt on the same admission. A `held` attempt blocks a retry command.

## Scenario B: authored prepared opening

- A launch of a prepared selection creates a `prepared-opening` admission with no attempt.
- `publishPreparedOpening` with a fixture release carrying three offered intentions publishes **passage ordinal 1 at sequence 1**: authored, no attempt, no Usage row, with the three intentions stored.
- A decision command choosing option 1 then admits a continuation at base 1 over a `passage` base.

## Assertions

| Case | Assertions |
| --- | --- |
| Lifecycle | A prepared opening is continued at base 1 over its `passage` base. An initialization admission with a non-NULL `base_kind` is refused. Sequences, kinds, ordinals and provenance as in the scenarios. A foundation proposal containing a passage is refused. An opening proposal without intentions is refused. An authored release without intentions is refused. An `opening-start` command on a story launched with `opening_policy = continue` and no `opening_block` is refused. The opening slot is unique (a second opening command loses and never admits). The composite FKs hold on every row |
| Commands | An identical launch replays one story and one receipt. A different intent under the same key gets `operation-conflict` |
| CAM-Q1 | Only the selected changes are published. Scratch is refused. Private files are hidden. A retry is fenced (a second executor is denied) |
| CAM-Q4 / AUTHZ-Q3 | The archive at each publication shows exact versions, and history keeps each version. The foundation and the authored opening are labelled. A reader with `can_read` but not `can_play` is allowed (R1-5). A non-member and a removed member are refused. No working, scratch, draft, receipt or adopted-source content is reachable |
| CAM-Q5 | The at-hand rows of each publication. A scratch read and an unselected new document never appear. An adopted read keeps its `adoption:<collection_id>@<edition>` scope (R1-3, R1-9) |
| Concurrency | A revocation racing a read, a seal and a publication: each either completes before the revocation commits or is refused after it. Two concurrent publications of one admission return one publication |
| Evidence and erasure | Story Play content rows are zstd frames or bounded deltas against the previous revision of the same file (STOR-INV-1). Erasing a revision that later revisions delta against re-encodes them, and every later revision still reads its exact text; I-1 holds after every step. A fork-copy closure check is not built here (no fork). Erasing a sealed body before publication refuses publication with nothing written. Every working mutation has a revision and every tool invocation has an effect row, with contiguous ordinals. Revisions survive settlement. `eraseContent` on a draft makes the draft, the revision and the effect read as erased, with no substitution |
| Corpus | The edition after each publication contains the expected documents and identities; a rename keeps the id |
| Grep safety | A polynomial pattern over `/story` returns `incomplete: 'deadline'` within the deadline plus the stated slack. The event loop stays responsive. No host walk runs |
| Export safety | `exports` resolution cannot reach `commitPublication`, `publishGenerated`, `publishPreparedOpening` or `admitInTransaction`. No non-test importer of `publication/` or `admission/`. No non-test caller of `commitManagedEdition` outside `story-play/src/publication/` (R1-13) |
| Termination | No `generateStep` after a successful submission. A mixed batch executes nothing (OD-3) |

**Not claimed:** creative quality (CAM-Q3); real model behaviour; durable recovery; the financial seam; Temporal; erasure fan-out from LIB.

[TASKS](SUBTASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](VERIFICATION.md).
