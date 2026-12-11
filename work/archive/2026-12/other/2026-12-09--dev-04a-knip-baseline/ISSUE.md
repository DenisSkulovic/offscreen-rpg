# DEV-04A | Install Knip and record the initial dead-code baseline

Compact direct Change, commissioned by the owner on 2026-12-08. **Done at source scope.** Candidate `bf8657798cd6e50771a11ee75326dbae47657892` independently accepted by ChatGPT on 2026-12-09. Squash-joined to `main` at `8cbcbb280` (candidate bf8657798).

## Outcome

Add exact root devDependency `knip@6.53.0`, root script `pnpm knip`, and a regenerated `pnpm-lock.yaml`. Run Knip once with native default workspace and plugin discovery. No `knip.json`, suppressions, deletions, CI gate or application source edits.

## Baseline

| Ref                | SHA                                    |
| ------------------ | -------------------------------------- |
| Integration target | `main` `f283f74fa` (post DEV-03A join) |
| Branch             | `change/DEV-04A-knip-baseline`         |

## Proof

| Check                                  | Result                                 |
| -------------------------------------- | -------------------------------------- |
| `pnpm install --frozen-lockfile`       | PASS                                   |
| `pnpm exec knip --version`             | PASS — `6.53.0`                        |
| `pnpm knip` (defaults, no config file) | PASS — exit 1 with findings (expected) |

### Initial finding counts (unconfigured)

| Category              | Count |
| --------------------- | ----: |
| Unused files          |    46 |
| Unused dependencies   |     2 |
| Unlisted dependencies |     9 |
| Unlisted binaries     |    25 |
| Unused exports        |   353 |
| Unused exported types |    59 |
| Duplicate exports     |     2 |

No configuration or execution errors. Knip completed analysis; nonzero exit reflects reported issues only.

## Changed paths

- `package.json` (+`knip` devDependency and script)
- `pnpm-lock.yaml`
- `pnpm-workspace.yaml` (unchanged; `knip@6.53.0` satisfies `minimumReleaseAge` without an exclude)

NOT RUN: CI, dependency cleanup, `knip.json`, full build, broad test suites.
