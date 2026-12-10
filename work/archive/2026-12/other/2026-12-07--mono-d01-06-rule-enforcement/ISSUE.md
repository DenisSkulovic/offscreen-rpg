# MONO-D01-06 | Baseline resolution, computed-import refusal, dead globs and `error` severity

**State: Done at source scope, 2026-12-07** (T01–T06 on `change/mono-d01-06-rule-enforcement`; independent diff review DEFENDED WITH CONDITIONS, no Critical/High, conditions corrected; join to `implementation/monorepo-engineering` follows). Sixteen rule entries are `error`; `no-unresolvable`, `no-cross-package-relative`, `no-cycle` and `schemas-pure` stay `warn` with named owners and triggers (PROOF P0). Workflow roots join `lint:web` with the first workflow file. CI and native qualification NOT RUN. Commissioned 2026-12-07 (dependency-gated). Independent readiness review 2026-12-07 against main `586d07efc`: no Critical or High. The owner commissioned this Change in the same batch as MONO-D01-05 through -08. Dispatch only after MONO-D01-05 has joined. No further owner commission is required. The baseline cannot be known until D01-05 runs `pnpm lint:deps`; the per-rule outcome below is decided by the T01 census on the dispatch tip, not by the 28 diagnostics observed at `5bf9111b7`. Not Done; no source changed. [Group](../2026-12-10--mono-d01-monorepo-engineering/implementation/EPIC.md) · [Tasks](SUBTASKS.md) · [Proof](VERIFICATION.md).

**Predecessors:** [MONO-D01-05](../2026-12-07--mono-d01-05-dependency-rules/ISSUE.md) joined (config, fixtures, CI step, recorded G-ISO result). D01-04 and INFRA B1a/B1b are already on main. Re-census if a Wave VI workspace, ESLint block or `module-graph` restriction has landed on the tip. The six dead globs named below are still unmatched on this main. The D01-04 `**/build/**` ESLint ignore stays.

## Authority

[Wave VII design](../2026-12-10--mono-d01-monorepo-engineering/WAVE-VII-CANDIDATE.md) §4.4 (ESLint and `exports` boundaries, computed-import refusal, dead-glob removal), §4.6 (warn to error), §6.2 (known baseline), §8 row D01-06. Owner-ratified 2026-12-06. No exception list, blanket exclusion or silent skip is authorized.

## Outcome

1. **Truthful baseline.** Every finding of `pnpm lint:deps` on the dispatch tip is classified by rule, owner path and resolution (fix now, retire by its owner, or unresolved). At `5bf9111b7` the census was 28 diagnostics: `tools/api-integration` (18) and `tools/verification` (10). That set is not closed. `stories` and `story-play` are now on main, and Wave VI packages may join before dispatch.
2. **Mechanical fixes only.** A finding is fixed here only when the correction is an ordinary import (a relative cross-package import replaced by a declared package's public export). A fix that needs a new dependency, a lockfile change, a new export or an exception is not made: the finding stays, with its owner and removal trigger. `tools/verification` `pg` stays DB-owner conditional ([group README](../2026-12-10--mono-d01-monorepo-engineering/implementation/EPIC.md)); no speculative install; no D08 resurrection.
3. **Computed-import refusal.** ESLint `no-restricted-syntax` bans `import()` and `require()` with a non-literal argument in `packages/web/*/src`, in `apps/web/{app,src}` outside `src/server`, in `src/schemas` closures and in workflow roots. Literal dynamic imports stay allowed (dependency-cruiser sees them).
4. **Dead globs removed.** ESLint blocks whose `files` match no current workspace are deleted: `packages/game`, `packages/domain/story-interface`, `packages/domain/campaign-contracts`, `packages/domain/admin-interface`, `packages/lab-interface`, `packages/workflows` (all verified absent at the base). Retired names inside live patterns stay.
5. **Severity.** Each rule moves from `warn` to `error` only when its D01-05 fixtures pass and its baseline is zero. A rule with an unresolved finding stays `warn`, carries a one-line comment naming the finding class, owner and trigger, and is listed in the receipt. The Change is Done when every rule is either `error` with zero findings or `warn` with a named, owned, truthful residual. If no rule can flip, report that rather than excluding paths.
6. **CI refusal.** With `error` rules present the `Dependency rules` step fails a planted fixture violation in a disposable copy; the production tree has zero `error` findings.

`pnpm lint:web:negatives` stays exact and gains the computed-import cases.

## Scope and exclusions

- In scope: the paths in [TASKS](SUBTASKS.md).
- Out of scope: new rules, rule meaning changes, `module-graph` retirement (D01-07), affected selection (D01-08), D08 script retirement (INFRA), dependency or lock edits, root `lint` cleanup (`.mjs` test `no-undef` is a separate MONO cleanup), `no-client-server-reach` retirement (design §9 S2, raised not adopted).

## Custody and dependencies

- **Root files.** `package.json` (only the `lint:web` glob edit, T04), `.dependency-cruiser.cjs` and `code.yml` (no edit expected) are held by this Change alone; INFRA, DEV and capability Changes serialize through the one root custodian.
- **`eslint.config.mjs` is shared** with unjoined W6-04 (its branch already adds the Usage composition restriction and `@offscreen/temporal-payloads` server-only patterns) and with W6-07 when that Change is commissioned ([Wave VI group](../2026-12-10--first-playable/implementation/EPIC.md)). WVW-03 is archived. Edit on the landed tip; never overwrite a peer's entry. The `**/build/**` ignore stays.
- **Owner paths.** Fixes in a package are limited to the named finding lines; capability owners keep their package contracts.

## Execution

One coordinator, serial T01 → T06. Proposed branch `change/mono-d01-06-rule-enforcement`, linked worktree, normal guard/join lock/archive/retirement. No installs, services or paid calls.

## Proof and closure

[PROOF](VERIFICATION.md). Full CI, pruned installs, image builds and DB integration are NOT RUN (acceptance lead). After join the planner records the per-rule final severity in the group README and D01-07's CHANGE.
