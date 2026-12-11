# DEV-04B | Configure Knip nonstandard entrypoints

Compact direct Change, commissioned by the owner on 2026-12-09. **Done at source scope.** Candidate `165e0b9c74a5d822d8ceecdca85f096f063e4ab0` independently accepted by ChatGPT on 2026-12-09. Squash-joined to `main` at `7f6f6c2a5` (candidate 165e0b9c).

## Outcome

Add root `knip.json` (Knip `6.53.0` schema) declaring confirmed nonstandard entrypoints, scoping the root workspace `project` glob to ordinary repository code while excluding `work/designs/**`, and ignoring five known external CLI binaries. Preserve default entry/plugin discovery via documented default entry globs per touched workspace.

Focused correction (same branch): remove top-level `ignoreFiles`; use root `project` plus `!work/designs/**` on root `entry` instead of committee-only file ignores.

## Baseline

| Ref                | SHA                                    |
| ------------------ | -------------------------------------- |
| Integration target | `main` `c33034dd6` (post DEV-04A join) |
| Branch             | `change/DEV-04B-knip-entrypoints`      |

## Proof

| Check                                  | Result                                                                                                                                              |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm knip` with corrected `knip.json` | PASS — exit 1 with findings only; three operational entrypoints not listed as unused files; `work/designs/open/**` specimens no longer unused files |
| `pnpm install --frozen-lockfile`       | NOT RUN                                                                                                                                             |

**Knip finding counts (post-correction):** unused files 19; unused dependencies 2; unlisted dependencies 6; unused exports 338; unused exported types 57; duplicate exports 2; configuration hints 4 (unmatched default entry globs — intentionally not chased).

**Limitation:** six unlisted-dependency findings remain for `work/designs/committee/**/walkthroughs/specimens/**/*.mjs` (Mastra walkthrough specimens). Root `project` exclusion removes `work/designs/open/**` unused-file noise and dropped three committee-related unlisted rows versus the prior `ignoreFiles` approach, but Knip still attributes imports in those committee specimen tests. No further suppressions or entry changes in this correction; residual Knip false positives preserved per owner direction.

NOT RUN: CI, dependency cleanup, application source edits, broad tests.

## Changed paths

- `knip.json`
