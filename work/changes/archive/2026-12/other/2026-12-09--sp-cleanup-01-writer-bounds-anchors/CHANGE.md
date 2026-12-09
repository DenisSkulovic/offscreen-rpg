# SP-CLEANUP-01 | Retire unused writer bounds and fix the stale runbook anchor

**State:** Done at source scope (2026-12-09). ChatGPT independent built review of candidate `0570b0cf84f7efeb3784eef252dced5770e2af13`: ACCEPT, no Critical, High or Medium findings.
**Kind:** implementation and documentation cleanup, compact direct route.
**Approval and owner:** ChatGPT direction of 2026-12-09 ("Story Play: compact independent cleanup"), from the census in the generation-step evidence pass. Requirements: [Story Play requirement set](../../../../../../packages/domain/story-play/REQUIREMENTS.md).
**Integration:** `main`, standalone squash, from `d873ce268`, joined onto `350567978`. **Landed SHA:** `a375781863c4d8650a6d42e30fd62d33834f5f82`. Branch `change/story-play-cleanup-01-writer-bounds-anchors` (candidate `0570b0cf8`, acceptance record `fb3de2d45`); worktrees retired.

## Outcome

- `WRITER_POLICY.maxProfileBytes` and `maxDirectionBytes` removed from `packages/domain/story-play/src/writing/policy.ts`, with their "Unused writer bounds" realization gap in the package README. No reader existed in packages, apps, tools or tests, and the composition digest reads only `WRITER_POLICY_VERSION` and `limits.maxSteps`.
- The two links to the old `#local-story-play-scripted-or-live-transport` anchor (`docs/runbooks/development.md`, `infra/development/README.md`) point at `#local-story-play-live-and-scripted-together`.

**Unchanged:** `WRITER_POLICY_VERSION` (`1.0.0`), every enforced bound, persisted identities, the generation-step mechanism and historical session entries. Landed footprint: 6 files, +20/−8 (four edits and two session entries). Between the candidate and the join, A02 (`350567978`) changed other parts of `policy.ts`; the merge was automatic and the landed diff of that file is exactly the three removed lines.

## Proof

| Check                                                                                                                  | Result                                                                                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Census under the join lock on `350567978`: readers of the two bounds and other links to the old anchor                 | None                                                                                                                                                                                              |
| Target's structure gate (`git show <target>:scripts/repo-tools/check-structure.mjs`) on the merged tree; pre-push gate | PASS; PASS                                                                                                                                                                                        |
| Story Play build and typecheck with dependencies, merged tree                                                          | PASS                                                                                                                                                                                              |
| `git diff --check`; remark on the three edited Markdown files                                                          | PASS; PASS                                                                                                                                                                                        |
| `composition-digest` and `writer` unit tests, join invocation                                                          | **FAIL as invoked: 0 pass, 2 fail.** The join script compiled the tests to a scratch `--outDir`, where they could not resolve workspace packages (`Cannot find module '@mastra/core/workspace'`). |
| Same tests built in place (`tsc -p tsconfig.test.json`) on the landed commit `a37578186`                               | PASS 22/22                                                                                                                                                                                        |
| Whole-repository `docs:links`                                                                                          | Exit 1 on 9 warnings, none from this Change: all link `docs/Denis_stuff_dont_delete`, a local folder absent from fresh worktrees. The stale-anchor warning is gone.                               |
| Full Story Play suite; durable Temporal tests                                                                          | NOT RUN (out of scope)                                                                                                                                                                            |

## Procedure defect

The join did **not** pass as performed. The locked script pushed to `main` after the focused tests reported 0 pass, 2 fail, because it did not stop on that result. The landed code was shown correct only afterwards, by the in-place 22/22 run. An earlier attempt had stopped correctly before any change, on an over-broad census guard that matched the declaration being removed.

Rule carried forward: a failed indispensable check stops publication. A locked join script must exit on every gate, test and check failure before `git push`, and test invocations must run as the package defines them, never through an improvised build location.
