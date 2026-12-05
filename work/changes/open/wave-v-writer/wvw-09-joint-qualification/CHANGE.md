# WVW-09 | Joint provider-free qualification with a scripted model

**State: PLANNED. Not commissioned and not reviewed.** [Group](../README.md). Branch `change/wvw-09-joint-qualification`. Depends on WVW-08. This is Candidate §5 item 5.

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
  - proposes the passage plus three changes (`c.md` as `spoiler`, the others defaulted) and `privateRetain: ['/scratch/idea.md']`.
- **Seal and publish.** `sealProposal`, then `prepareManagedEdition`, then `commitPublication` (relative test import).
- **Three continuations:**
  - **1:** reads `a.md` and edits it with CAS. A concurrent fixture write in between forces a `StaleFileError`; the model re-reads and edits. It also renames `b.md` and publishes.
  - **2:** proposes a scratch path, gets a `recoverable` refusal and corrects it through `submit_proposal` (OD-3). It then submits a mixed batch, which is refused with `submission-not-alone`, and finally submits alone; the turn ends with no further generation after the successful seal. It reads the retained draft at `/drafts/<id>.md`, writes its text into `/story/…`, releases the draft and publishes.
  - **3:** removes `c.md` and creates a new document at the same path, selects both (`{removed}` and `{path}`, R1-1), discards one other change, and publishes. Then a replay of `commitPublication` returns the same publication.

**Assertions:**

| Case | Assertions |
| --- | --- |
| CAM-Q1 | Only the selected changes are published; scratch is refused; private files are hidden; a retry is fenced (a second executor is denied) |
| CAM-Q4 / AUTHZ-Q3 | The archive at each publication; a spoiler is hidden until `showSpoilers`; history keeps each version's class; new documents default to spoiler; a revision inherits; a reader with `can_read` but not `can_play` **is allowed** (R1-5); a non-member and a removed member are refused; no working, scratch, proposal, receipt or adopted-source content is reachable |
| CAM-Q5 | At-hand after each publication |
| Corpus | The edition after each publication contains the expected documents and identities (a rename keeps the id) |
| Export safety | `exports` resolution cannot reach `commitPublication`; a repo grep finds no non-test importer of `publication/commit` |

**Not claimed:** creative quality (CAM-Q3), real model behaviour, durable recovery, the financial seam.


## R1 corrections

These bind over any conflicting text above; the contracts are in the [group README](../README.md#review-corrections-r1-independent-audit-of-6bec7e47f-2026-12-05).

- **R1-3:** a scratch read and an unselected new document never appear in at-hand rows.
- **R1-12:** an attempt to edit an earlier passage is refused.
- **R1-13:** export safety also checks for no `src/index.ts` re-export of `publication/commit`, and no non-test caller of `commitManagedEdition` outside `story-play/src/publication/`.

[TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md).
