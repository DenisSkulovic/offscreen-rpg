# DS-TOOL-01 | Run the design system browser tests in CI

**Type:** Improvement
**State:** Done
**Blocked:** no
**Parent:** [component requirements](../../../../open/component-requirements/EPIC.md), with DS-CONF-01
**Target branch:** `main`
**Selected by:** the owner, 2026-12-11 ("we want the best set of requirements, as per the best industry standards. Light-dark modes, CI, whatever and everything", then "merge and proceed. Full steam ahead"), for the three quality-control changes below.

## Outcome

CI runs the design system's browser tests, every story under axe in both color schemes, and the screenshot comparison, in the pinned Playwright image, on every code push and pull request. The controls lose the ESLint entry of the retired qualification script and take the lockfile resolution the Vitest 5 upgrade produces. Nothing else in the controls changes.

## Requirements

- **Kind of change:** maintenance (adaptive) of the quality controls, built to the DS-REQ-01 owner decision and the [web stack rule](../../../../../.agents/rules/stack-web.md) (stories are CI browser tests: Vitest browser mode, Playwright provider, axe WCAG 2.2 A/AA, play interactions, screenshot baselines in both schemes; the browser is installed by the CI job, never by ordinary install).
- **Requirements built to:** [DS-36, DS-37](../../../../../packages/web/design-system/REQUIREMENTS.md) and the browser-verified statements DS-9, DS-16, DS-17, DS-20 to DS-24, DS-29, DS-35 and DS-40; every other rule unchanged.
- **Open questions:** none.

## Scope

- **In scope:**
  - `.github/workflows/code.yml`: a `design-system-browser` job in `mcr.microsoft.com/playwright:v1.65.2-noble` that installs the design system's dependency closure from the frozen lockfile and runs `test:browser` with `DS_VISUAL=1`.
  - `eslint.config.mjs`: remove the globals block for `packages/web/design-system/test/browser/qualify.mjs`, which DS-CONF-01 deletes.
  - `pnpm-lock.yaml`: the tool resolution change the catalog Vitest 3.2.7 → 5.1.2 upgrade causes. ESLint and its plugins stay at their versions; only ESLint's `supports-color` peer resolves to 9.4.0 instead of 8.1.1, because Vitest 3 no longer brings 8.1.1 in.
- **Out of scope:** every other rule, threshold, allowance and job; the design system source and tests (DS-CONF-01).
- **Removed or replaced:** the hand-run `qualify.mjs` proof (by the CI job) and its ESLint entry.

## Specification impact

| Specification | Disposition | Evidence or decision                                                     |
| ------------- | ----------- | ------------------------------------------------------------------------ |
| Product       | unchanged   | Controls carry no product behavior                                       |
| System        | unchanged   | No system requirement names the design system's verification             |
| Component     | unchanged   | DS-36 and DS-37 already require the story checks; DS-CONF-01 builds them |
| Related pages | unchanged   | The web stack rule already names CI browser tests (DS-REQ-01)            |

## Verification plan

- **Acceptance criteria:** in the pinned image, a frozen filtered install followed by `pnpm --filter @offscreen/design-system test:browser` with `DS_VISUAL=1` passes: 16 browser tests, 66 stories in each scheme under axe, 132 screenshots equal to `test/screenshots`. ESLint over the repository reports no finding from the removed block. The lockfile changes no ESLint, TypeScript, Prettier, Knip, dependency-cruiser, Turbo or yaml version.
- **Checks:** the target's structure gate with `--allow-control-change <reviewed revision>` at the merge; the container run above; the web Vitest workspaces on the merged tree. The workflow job itself first runs on the push (`main` has no branch protection), so its result is recorded after the merge.

## Review and closure

- **Independent review:** APPROVE of revision `7b818bc95` (2026-12-11): scope equals this record, lockfile tool versions unchanged (only ESLint's `supports-color` peer suffix), job consistent with the image and scripts, no check weakened. Low findings: committed `.vitest/` failure attachments (removed and ignored in `e018c43f7`, not a control); animated overlays in screenshots, watch the first CI runs.
- **Re-review:** main moved to `45379d69f` (MONO-02 changed `code.yml` and `eslint.config.mjs`); after merging it, APPROVE of revision `a4fac0cf7`: the same two scoped changes, MONO-02 preserved, lockfile still only the peer suffix.
- **Merge:** squashed with DS-CONF-01 under `--allow-control-change a4fac0cf7`; the merged tree's controls equal the reviewed revision's. The CI job's first result is seen after the push.
