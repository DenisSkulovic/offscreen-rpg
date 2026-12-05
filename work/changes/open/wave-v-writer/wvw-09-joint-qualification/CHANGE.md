# WVW-09 | Joint provider-free qualification with a scripted model

**State: PLANNED, corrected through R3 (2026-12-05). Not commissioned; re-review pending.** [Group](../README.md). Branch `change/wvw-09-joint-qualification`. Depends on WVW-08. This is Candidate §5 item 5.

**Outcome.** One native integration suite, `packages/domain/story-play/test/integration/writer-joint.integration.ts`, on one disposable PostgreSQL cluster. All migrations are applied through `applyMigrations`. Each run creates its own stories, profiles, skills and reference collections through the real package APIs.

**Scenario:**

- **Fixtures, all through the real APIs:** an ordinary reference collection with an edition; a published fixture skill; a profile; a story with that profile and reference.
- **Initialization.** A fixture inserts the admission (purpose `initialization`, base 0) and the attempt (PD-2).
- **Scripted model.** It acts only through the WVW-08 `runWriterTurn` `generateStep` port and the real bindings:
  - lists and greps `/reference/lore`;
  - loads the skill;
  - creates `/story/characters/a.md`, `/story/places/b.md` and `/story/plans/c.md`;
  - writes a scratch note;
  - writes a passage file;
  - calls `submit_proposal` alone with the passage plus three changes (`c.md` as `spoiler`, the others defaulted) and `privateRetain: ['/scratch/idea.md']`. The turn ends on the successful seal.
- **Publish.** `prepareManagedEdition` from the sealed rows, then `commitPublication` (relative test import).
- **Three continuations:**
  - **1:** reads `a.md` and edits it with CAS. A concurrent fixture write in between forces a `StaleFileError`; the model re-reads and edits. It also renames `b.md` and publishes.
  - **2**, in this order, all **before** any successful submission:
    1. reads the retained draft at `/drafts/<id>.md` and writes its text into `/story/…`;
    2. tries to edit the earlier passage document → `published-passage` refusal;
    3. calls `submit_proposal` with a scratch path → recoverable refusal, no effect;
    4. sends a batch of `submit_proposal` plus `write_file` → `submission-not-alone` for both calls, nothing executed;
    5. calls `submit_proposal` alone with the corrected proposal, including `releaseDrafts: [<id>]` → sealed.

    The scripted model then has further steps queued; the test asserts `generateStep` is **not** called again, and that a later direct provider write is fenced. Then publish.
  - **3:** removes `c.md` and creates a new document at the same path, discards one other change, and submits both (`{removed}` and `{path}`, R1-1). The test then simulates a lost seal acknowledgement and resolves it with `resolveWorkingEffect` on the sealed attempt, and publishes. A fixture then publishes a competing edition, and a replay of `commitPublication` still returns the same publication (replay before stale base).

**Assertions:**

| Case | Assertions |
| --- | --- |
| CAM-Q1 | Only the selected changes are published; scratch is refused; private files are hidden; a retry is fenced (a second executor is denied) |
| CAM-Q4 / AUTHZ-Q3 | The archive at each publication; a spoiler is hidden until `showSpoilers`; history keeps each version's class; new documents default to spoiler; a revision inherits; a reader with `can_read` but not `can_play` **is allowed** (R1-5); a non-member and a removed member are refused; no working, scratch, proposal, receipt or adopted-source content is reachable |
| CAM-Q5 | At-hand after each publication; a scratch read and an unselected new document never appear; an adopted read keeps its `adoption:<collection_id>@<edition>` scope (R1-3, R1-9) |
| Corpus | The edition after each publication contains the expected documents and identities (a rename keeps the id) |
| Export safety | `exports` resolution cannot reach `commitPublication`; no `src/index.ts` re-export of `publication/commit`; a repo grep finds no non-test importer of it, and no non-test caller of `commitManagedEdition` outside `story-play/src/publication/` (R1-13) |
| Termination | No `generateStep` after a successful submission; a mixed batch executes nothing (OD-3) |

**Not claimed:** creative quality (CAM-Q3), real model behaviour, durable recovery, the financial seam.



[TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md).
