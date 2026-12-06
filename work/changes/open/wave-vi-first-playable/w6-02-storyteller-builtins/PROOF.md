# W6-02 | Proof

All NOT RUN at planning. Native gates run on a disposable PostgreSQL 18.7 behind `DB_TEST_ADMIN_URL`, serially (migration 0001 asserts cluster-global roles). Without the variable they report NOT RUN. No paid call and no shared or production database.

| Gate | Before | Content |
| --- | --- | --- |
| G01 source | Join | Build, typecheck and unit tests for `@offscreen/storyteller` and `@offscreen/storyteller-publish`; `storyteller-publish check content/storyteller` exits 0; `tools/db-migrations` tests (baseline, journal, rolling guards); module graph; lint |
| G02 native (worker, T07) | Join | The existing STO-Q1/Q2 suites unchanged, plus the cases below |
| G03 STO acceptance (acceptance lead) | Group acceptance | SCP §11 Storyteller rows, re-run independently from G02's fixtures |

## G02 cases

Mapped to [SCP §11](../../../../designs/open/starter-content/E2-CANDIDATE.md#11-proof-all-not-run).

- **First publication.** Publish `content/storyteller` into an empty database:
  - 4 roots, 4 revisions, 5 skill versions and 4 release rows;
  - no `storyteller_profile_member` row for any built-in.

  A second run reports `replayed` for every profile, with unchanged row counts.
- **Concurrent publishers.** Two connections publish the same key, sequence and digest: one root, one revision, one release. The same sequence with a changed body gives `refused: conflict`.
- **Sequences.** Sequence 2 with identical content adds a release row pointing at the same revision. Sequence 3 with changed `creativeDefaults` only adds a new revision and release, with a different digest. Then:
  - sequence 1 replays exactly;
  - sequence 2 after 3 is `stale` with no row;
  - archive state is unchanged by any publish.
- **Integrity.**
  - A root inserted by the admin connection with `builtin_key = 'novelist'` under another id refuses `integrity`, and nothing is written.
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
