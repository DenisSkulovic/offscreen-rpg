# W6-02 | Proof

G01 and G02 PASSED (see the [receipt](#receipt-2026-12-07)); G03 is NOT RUN. Native gates run on a disposable PostgreSQL 18.7 behind `DB_TEST_ADMIN_URL`, serially (migration 0001 asserts cluster-global roles). Without the variable they report NOT RUN. No paid call and no shared or production database.

| Gate | Before | Content |
| --- | --- | --- |
| G01 source | Join | Build, typecheck and unit tests for `@offscreen/storyteller` and `@offscreen/storyteller-publish`; `storyteller-publish check content/storyteller` exits 0; `tools/db-migrations` tests (baseline, journal, rolling guards); module graph; lint |
| G02 native (worker, T07) | Join | The existing STO-Q1/Q2 suites unchanged, plus the cases below |
| G03 STO acceptance (acceptance lead) | Group acceptance | SCP §11 Storyteller rows, re-run independently from G02's fixtures |

## G02 cases

Mapped to [SCP §11](../../../../open/first-playable/starter-content/E2-CANDIDATE.md#11-proof-all-not-run).

- **First publication.** Publish `content/storyteller` into an empty database:
  - 4 roots, 4 revisions, 5 skill versions and 4 release rows;
  - no `storyteller_profile_member` row for any built-in.

  A second run reports `replayed` for every profile, with unchanged row counts.
- **Concurrent publishers.** Two connections publish the same key, sequence and digest: one root, one revision, one release. The same sequence with a changed body gives `refused: conflict`.
- **Sequences.** Sequence 2 with identical content adds a release row pointing at the same revision. Sequence 3 with changed `creativeDefaults` only adds a new revision and release, with a different digest. Then:
  - sequence 1 replays exactly;
  - an already recorded sequence 2 sent after 3 replays; a never recorded sequence at or below the maximum is `stale` with no row;
  - archive state is unchanged by any publish.
- **Integrity.**
  - A root inserted by the admin connection with `builtin_key = 'novelist'` under another id refuses `integrity`, and no profile, revision, release or member row is written. Skill versions persist before the profile transaction (SCP §3.1 step 2).
  - A reused skill whose blob content was altered refuses `integrity-mismatch` before any profile write, and the blob is unrewritten.
  - A `treeDigest` mismatch refuses in `check`.
- **Unknown acknowledgement.** Kill the connection after `COMMIT` is sent (test hook on the pool client). The command resolves by `readRelease` and reports `published` or `replayed`, never a second revision.
- **Selection and default.**
  - Archive `novelist`: `defaultProfile` is `unavailable`; `observer` is still selectable by explicit pin; `listSelectableProfiles` excludes `novelist`.
  - An EDITOR member's custom profile is not listed; the OWNER's is.
  - Filtering happens before pagination (`limit 1` over two archived and one active root returns the active one).
  - An older exact pin of an advanced built-in is still acquired by `requireSelectableProfileInTransaction`.
- **Resolver.** `resolveBuiltinRelease` returns the exact pair, and `undefined` for a wrong digest or an unknown sequence. It ignores archive state.
- **Creative defaults.**
  - A custom save with a NUL in `tone.guidance` refuses at parse.
  - Copy-first of a built-in carries identical canonical defaults.
  - Restore of an older revision restores its defaults.
- **Privileges.** `game_runtime` cannot `UPDATE` or `DELETE` `storyteller_builtin_release`.

## Receipt (2026-12-07)

Candidate `1f566b438`, containing target `9315f567d`. Node 24.19.0.

| Gate | Result |
| --- | --- |
| G01 | PASS. Build and typecheck pass; unit tests: `@offscreen/storyteller` 33/33, `@offscreen/storyteller-publish` 6/6, `@offscreen/db` 45/45, `@offscreen/db-migrations` 12/12 plus 11/11 rolling guards; `check` exits 0 for four profiles; `check:schema` PASS; eslint on the changed files PASS; module-graph tests 39/39. The module-graph run itself reports `fail` with the same 2 errors and 88 warnings as the target |
| G02 | PASS. `pnpm --filter @offscreen/storyteller test:integration` 31/31, 0 skipped, serial, disposable PostgreSQL 18.7 (`postgres:18.7-bookworm`, loopback, removed afterwards) |
| G02, command | PASS, one-off runs as `game_runtime`, not committed tests: `publish` twice gives four `published` then four `replayed`; with each release `COMMIT` reply dropped by a proxy after the server answered, the command reports four `replayed` and the database holds 4 roots, 4 revisions and 4 releases |
| G03 | NOT RUN (acceptance lead, group acceptance) |

**Migration:** `0009_serious_thunderbolt`: table `storyteller_builtin_release` with its keys, checks and index, nullable `storyteller_profile_revision.creative_defaults` with its check, and `REVOKE UPDATE, DELETE` from `game_runtime`. No backfill. The target's journal unit test expected 8 migrations while it carried 9; it now expects 10.

**Independent review:** ACCEPT, no Critical or High, over `9315f567d..8f0fdd1df` and the delta to `1f566b438`. Its publisher-validation and per-profile-outcome findings are fixed.

**Residual, recorded for the Storyteller owner:**
- Medium: `publishBuiltinProfile` turns any failure of the profile transaction into `unknown` and discards the cause, so the operator sees no reason.
- Medium: the command's `unknown` resolution has no committed test (proved once, above).
- Low: the concurrent-publishers case does not force the two transactions to overlap.
- Low: `profileFile` in a manifest may point outside its profile directory.
- Low: the UTF-8 decoder strips a leading BOM, so stored bytes could differ from the manifest's digest. No current content has one.
- Low: publication builds content with `normalizeContent` only, not `profileContentSchema`.
- Low (W6-08): a save that omits `creativeDefaults` clears them, so the route must pass them through.
- Low: the Change's TypeScript files are not Prettier-formatted.
