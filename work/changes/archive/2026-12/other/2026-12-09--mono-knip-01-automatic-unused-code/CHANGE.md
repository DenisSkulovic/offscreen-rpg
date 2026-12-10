# MONO-KNIP-01 | Automatic unused-code enforcement

**Status:** Done at source scope (2026-12-09). ChatGPT REVISE of `0f76a5092`, then focused ACCEPT of `75b8a85be` ([review](REVIEW.md)). Squash-joined to `main` at `446682d09` with `--allow-control-change 75b8a85be`.

**Commission:** owner, 2026-12-09, bounded tooling Change that modifies the protected structure gate and creates its initial Knip inherited-debt allowance. Baseline `main` `efa7264d2`; refreshed onto `main` `8c9a375f6` for review and `7df85a5f3` for the join, where the census is unchanged (no inherited workspace became clean, nothing outside the list has findings). Requirement: [D1, coverage by convention](../../../../../../docs/technical/platform/monorepo-engineering.md). Mechanism selected from the D1/D3 investigation: native negated `-W` over a shrink-only list.

## What changed

Only `scripts/repo-tools/check-structure.mjs` changes behavior. No new script, dependency or Knip configuration.

- **T01 census.** `pnpm exec knip --production --include-entry-exports` at `efa7264d2` with Knip 6.53.0 found 35 workspaces (pnpm discovery), 31 with findings. The root and the three formerly enforced packages (`foundation/config`, `web/admin`, `web/authn`) are clean and are not listed. The 31 are the initial `knip-inherited.json`.
- **T02 enforcement.** `KNIP_ENFORCED` is retired. Knip runs twice:
  - one full JSON analysis, run before anything is pruned, used to find inherited workspaces that are clean or gone, and to list findings in the touched files of inherited workspaces (tools workspaces included, since attribution is by listed directory). The report is validated against the Knip 6.53.0 JSON reporter: `issues` is an array of rows, each with a relative `file` (no `..`), only `owners` metadata and the reporter's 18 category keys, every category an array of objects, and at least one finding per row, since the reporter writes a row only for a file with findings. Any other shape is a failed analysis;
  - one native run with `-W '!<workspace>'` for each inherited entry, which blocks. The inherited workspaces stay in the analysis, so their imports still count as uses. An empty list runs the full analysis.

  The previous touched-workspace Knip run is gone.

- **T03 allowance custody.** `knip-inherited.json` is an allowance, not a control file.
  - Entries are exact workspace directories with two or more plain segments: no glob, negation, traversal, trailing slash or bare package name (the root's unscoped name is `offscreen-rpg`). The array is strictly sorted, which also rules out duplicates.
  - The candidate must always have the file; an empty allowance is `[]`.
  - An entry must be on the target's list, and with authorization on the reviewed revision's too. A target without the file admits entries only from the reviewed revision. With authorization, the reviewed revision must have a valid list.
  - A missing target list is not an error: it marks a target from before migration, which admits only the reviewed list of the authorized migration. A malformed target list, a missing or malformed candidate list, and, with authorization, a missing or malformed reviewed list are refused by name, before any membership check. All refusals happen before any pruning.
- **T04 pruning.** `--prune` removes exactly the entries the validated analysis attributes no row to: clean or deleted workspaces. Any finding category, an unused file included, keeps a workspace listed. Without `--prune`, a stale entry fails the gate with the command to run. A failed or malformed analysis fails the gate; with `--prune` it stops before either allowance file is written, and without it the other checks still report.
- **T06.** Edited in place: `AGENTS.md` (Knip pruning needs no authorization; additions never), [code quality](../../../../../../.agents/rules/code-quality.md#structure-gate), [Git lifecycle](../../../../../../.agents/rules/git-lifecycle.md#structure-gate-at-the-join) and the [requirement set](../../../../../../docs/technical/platform/monorepo-engineering.md) (D1 realization, the Unused code row, gap 2).

## Evidence

| Check                                                                                         | Result                                                                                                                                                        |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `node --test scripts/repo-tools/check-structure.test.mjs`                                     | 13/13 PASS (9 existing, 4 for allowance custody and report validation; fixtures default to a migrated `[]`, one pre-migration fixture remains)                |
| Same witness against main's gate                                                              | 3 of 13 fail (allowance tests)                                                                                                                                |
| Same witness against the first candidate `0f76a5092`                                          | 3 of 13 fail (missing candidate list in migration, malformed target, malformed report rows)                                                                   |
| Real tree, unauthorized                                                                       | refused: `check-structure.mjs` changed, and the 31 entries are not allowed                                                                                    |
| Candidate gate with `--allow-control-change <candidate>` (isolated proof, not authorization)  | PASS against `8c9a375f6`, census unchanged                                                                                                                    |
| Main's gate on the candidate tree, same authorization                                         | PASS                                                                                                                                                          |
| Time and peak memory                                                                          | candidate gate 7.8 s, about 715 MB; main's gate on main 4.7 s, about 680 MB. Knip adds two full analyses of about 1.5 s and 330 MB each; ESLint sets the peak |
| Native specimens (disposable worktree at `96522327f`, gate code identical to the candidate's) | 20 checks PASS, listed below                                                                                                                                  |

Specimens, run with `--target <candidate>` so the target already has the list:

1. A new unused export in `packages/web/admin` (formerly enforced): refused.
2. A new clean workspace: passes with no configuration edit.
3. A new workspace with an unused export: refused, naming it.
4. A new library imported only by `apps/worker` (inherited): not reported.
5. `packages/web/library-x` beside inherited `packages/web/library`, with an unused export: refused.
6. A touched file in an inherited workspace: its finding (`hostWorker`) is printed as not blocking, and the gate passes.
7. Adding `packages/web/admin` to the list, with `--prune`: refused; neither allowance file changed.
8. Removing still-dirty `apps/worker` from the list: refused by Knip, naming `hostWorker`.
9. `text-versioning` made clean: the ordinary gate fails with the prune instruction; `--prune` removes exactly that entry and passes; a new finding there then blocks.
10. `tools/storyteller-publish` deleted: the gate fails; `--prune` removes exactly that entry.
11. An empty list: every workspace is enforced and the gate refuses.
12. Non-JSON Knip output with `--prune` and a clean inherited workspace: the gate fails and the list is unchanged.
13. Migration with an entry beyond the reviewed list: refused.
14. A missing list: refused.
15. The review's malformed record (`"exports": "invalid"`) with `--prune` and a clean inherited workspace: refused; neither allowance file changed.
16. `text-versioning` with only an unused file: stays listed after `--prune`; the file is reported as not blocking.

The first run of 2 and 6 on the corrected gate failed: with changed manifests, pnpm printed its install check ahead of the JSON. The analysis now runs `pnpm --reporter=silent exec`, and both pass. The witness covers the rest: authorization never restores a retired entry, a failed analysis prunes nothing, malformed entries are refused, and the MONO-CTL-01 guarantees still hold.

At the join, under the lock, on the reconciled tree: the target's gate and this gate, both with `--allow-control-change 75b8a85be`, and the witness 13/13, all PASS against `7df85a5f3` with no control or allowance drift from `75b8a85be`; the pre-push hook passed with the same authorization. Remote CI is NOT RUN.

## Limitations

- A new finding inside an inherited workspace is reported for touched files and does not block until that workspace is clean and leaves the list (accepted).
- Findings are attributed to an inherited workspace by directory prefix. A workspace nested inside an inherited one would have its findings counted toward the parent, which keeps the parent from being pruned; none exists today.
- The gate now runs two full Knip analyses (about +3 s).

## Remaining

- Independent built-result review, then the locked join with both the target's gate and this gate on the reconciled tree.
- MONO joint qualification remains outstanding.
