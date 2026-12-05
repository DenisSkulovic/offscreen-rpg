# WVW-R01 | Read authority corrections for WVW-01 and WVW-03, plus WVW-05 hardening

**State: DONE at source scope 2026-12-05 (owner commission).** [Group](../../../../open/wave-v-writer/README.md). Source on `change/wvw-r01-read-authority`. F01–F04 and M1–M3, L4, L5 corrected. Native Collections 20/20 and Storyteller 14/14 on a disposable PostgreSQL 18.7; agents 128/0; models agent-turn 48/0. Original N01 17/17 and STO 12/12 remain evidence for `1283d6e25`. Accepted deviations: restore also runs the skill-set check; `listProfiles` locks candidate roots then re-reads the page; the duplicate-name proof is native only; the old provider test asserting read-only/repeatable-read is inverted.

**Source.** Initial independent source review of `1283d6e25` (owner-forwarded, 2026-12-05), F01–F04. Each was confirmed against source by the custodian:

| ID | Severity | Confirmed defect | Anchor |
| --- | --- | --- | --- |
| F01 | High | `editionFilesystem` runs every read in `{accessMode: 'read only', isolationLevel: 'repeatable read'}`. PostgreSQL refuses `SELECT … FOR SHARE` in a read-only transaction, so the agreed R1-10 `authorize(tx)` (member row, then attempt row `FOR SHARE`) cannot run. Under repeatable read, locking a concurrently updated row raises a serialization failure. The native test proves only that `authorize` receives the transaction, not a locking callback. | `document-collections/src/adapters/mastra-filesystem/edition-filesystem.ts:52–60` |
| F02 | High | `readDocument` never checks that the edition exists. An open interval (`to_edition IS NULL`) satisfies `liveAt` for any future edition number, so edition 999 returns current content. `listDocuments` and the provider do check. | `document-collections/src/editions/read.ts:166–206` |
| F03 | High | Ordinary reads authorize and fetch in separate autocommit statements with no retained lock. A revocation can commit between them, and the later statement (a new READ COMMITTED snapshot) can return content committed after the revocation. | Collections `editions/read.ts` `authorizeRead` (`:40`) and its four callers; Storyteller `profiles/reads.ts:65–140` and `listProfiles` |
| F04 | High | Profile saves check only that skill version ids exist. `skillSourceFor` throws when two selected versions share a skill name, so a saved revision can later fail writer composition. | `storyteller/src/profiles/operations.ts:179, :286`; `skills/skill-source.ts:40–42` |

**Outcome.**

1. **F01.** The provider's read transaction becomes an ordinary read-committed transaction: no `accessMode` or `isolationLevel` option. It still runs `authorize(tx)` first, then the existence check, then the read, and performs no mutation. The edition is immutable, so one snapshot is not needed for consistency.
2. **F02.** `readDocument` returns `NOT_AVAILABLE` when `editionExists` is false, inside the same transaction as F03.
3. **F03.** Reuse the existing locks; no authorization framework.
   - **Collections.** Every ordinary read (`getCurrentEdition`, `listDocuments`, `readDocument`, `listDocumentHistory`) runs in one transaction that locks the actor's `collection_grant` row `FOR SHARE`. This matches R1-10's member-row rule and does not block edits, which lock the root. The read takes `db`, not an arbitrary executor. A caller that already holds a transaction may pass it.
   - **Storyteller.** Every read (`getProfile`, `listProfileHistory`, `getProfileRevision`, and `listProfiles` page items) runs in one transaction. The root is locked `FOR SHARE` because public and archived state live on the root. Membership mutations already take the root `FOR UPDATE` first, so this serializes against role change, removal, public and archive.
4. **F04.** Every mutation that captures a skill set (create, save, restore and clone, if clone re-validates) refuses selected versions with duplicate skill names, returning `{status: 'ambiguous-skill'}` before the revision insert. This is the same check `skillSourceFor` makes. `skillSourceFor` keeps its throw as a defensive invariant.

5. **WVW-05 hardening.** An independent diff review of WVW-05 (`0c91f2a3b..48f71a174`) found no Critical or High issue. It reported three Medium and two Low items, all confirmed and all non-blocking. They are fixed here because each is small:
   - **M1:** `trackWrites` (`workspace-tools.ts:144–146`) returns the workspace untouched when it has no static filesystem. A resolver-backed workspace would bypass write tracking and could report known-no-effect after a write landed. Fix: refuse such a workspace at bind time, and per call with `failed`/`workspace-config-mismatch`.
   - **M2:** `MASTRA_TOOL_VERSION` (`:21`) is hard-coded. Fix: a unit test equating it to the installed `@mastra/core` version.
   - **M3:** tests do not catch some effect-classification regressions. Fix: add these cases:
     - "provider reports nothing, then the mutator throws" for each of `write_file`, `edit_file` and `delete` (recursive);
     - an abort after entry with no provider fact;
     - the exact effect asserted in the existing abort test.
   - **L4:** `matchesToolsConfig` should also require `hooks` and `background` to be unset.
   - **L5:** a unit test for the changed `invokeText` throw path.

**Not changed:** tables, migrations, privileges, mutation order, the receipt model, and the binding design.

**Proof.** The original native results (N01 17/17 and STO 12/12 on `1283d6e25`) remain evidence for that revision. After correction, rerun in full on one disposable PostgreSQL 18:

- **N01 plus new cases:**
  - a locking `authorize` (grant row `FOR SHARE`) succeeds inside `readFile` and `readdir`;
  - a concurrent revoke blocks until the read commits;
  - a revoke committed first gets the refusal;
  - `readDocument` at a nonexistent future edition gets `NOT_AVAILABLE`;
  - an ordinary read racing a revocation never returns a version committed after the revoke.
- **STO plus new cases:**
  - a revoke or unshare racing `getProfile` serializes;
  - a duplicate-name skill selection is refused, with no revision row written.
- Unit tests, `check:schema` and `git diff --check`.

[TASKS](TASKS.md)
