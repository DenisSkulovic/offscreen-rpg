# MONO-D01-06 | Baseline resolution, computed-import refusal, dead globs and `error` severity

**State: PLANNED, not commissioned.** Only MONO-D01-04 is commissioned. Dispatchable only after an owner commission and after MONO-D01-05 has joined. Planning base `main` `5bf9111b79002357d1065300a83e5a0db499ac20`. The baseline cannot be known until D01-05 runs `pnpm lint:deps`; the per-rule outcome below is therefore decided by the T01 census, not assumed. Not Done; no source changed. [Group](../README.md) · [Tasks](TASKS.md) · [Proof](PROOF.md).

**Predecessors:** [MONO-D01-05](../mono-d01-05-dependency-rules/CHANGE.md) joined (config, fixtures, CI step, recorded G-ISO result), which in turn follows D01-04 and INFRA B1a/B1b. Refresh on any Wave V/VI workspace, ESLint or `module-graph` edit that landed after the base.

## Authority

[Wave VII design](../../../designs/open/monorepo-engineering/WAVE-VII-CANDIDATE.md) §4.4 (ESLint and `exports` boundaries, computed-import refusal, dead-glob removal), §4.6 (warn to error), §6.2 (known baseline), §8 row D01-06. Owner-ratified 2026-12-06. No exception list, blanket exclusion or silent skip is authorized.

## Outcome

1. **Truthful baseline.** Every finding of `pnpm lint:deps` is classified by rule, owner path and resolution (fix now, retire by its owner, or unresolved). The known set is 28 diagnostics: `tools/api-integration` (18: relative imports, undeclared `pg`/`playwright`, in the `d08-native*` scripts that INFRA may retire) and `tools/verification` (10). These classes are not assumed complete.
2. **Mechanical fixes only.** A finding is fixed here only when the correction is an ordinary import (a relative cross-package import replaced by a declared package's public export). A fix that needs a new dependency, a lockfile change, a new export or an exception is not made: the finding stays, with its owner and removal trigger. `tools/verification` `pg` stays DB-owner conditional ([group README](../README.md)); no speculative install; no D08 resurrection.
3. **Computed-import refusal.** ESLint `no-restricted-syntax` bans `import()` and `require()` with a non-literal argument in `packages/web/*/src`, in `apps/web/{app,src}` outside `src/server`, in `src/schemas` closures and in workflow roots. Literal dynamic imports stay allowed (dependency-cruiser sees them).
4. **Dead globs removed.** ESLint blocks whose `files` match no current workspace are deleted: `packages/game`, `packages/domain/story-interface`, `packages/domain/campaign-contracts`, `packages/domain/admin-interface`, `packages/lab-interface`, `packages/workflows` (all verified absent at the base). Retired names inside live patterns stay.
5. **Severity.** Each rule moves from `warn` to `error` only when its D01-05 fixtures pass and its baseline is zero. A rule with an unresolved finding stays `warn`, carries a one-line comment naming the finding class, owner and trigger, and is listed in the receipt. The Change is Done when every rule is either `error` with zero findings or `warn` with a named, owned, truthful residual. If no rule can flip, report that rather than excluding paths.
6. **CI refusal.** With `error` rules present the `Dependency rules` step fails a planted fixture violation in a disposable copy; the production tree has zero `error` findings.

`pnpm lint:web:negatives` stays exact and gains the computed-import cases.

## Scope and exclusions

- In scope: the paths in [TASKS](TASKS.md).
- Out of scope: new rules, rule meaning changes, `module-graph` retirement (D01-07), affected selection (D01-08), D08 script retirement (INFRA), dependency or lock edits, root `lint` cleanup (`.mjs` test `no-undef` is a separate MONO cleanup), `no-client-server-reach` retirement (design §9 S2, raised not adopted).

## Custody and dependencies

- **Root files.** `package.json` (only the `lint:web` glob edit, T04), `.dependency-cruiser.cjs` and `code.yml` (no edit expected) are held by this Change alone; INFRA, DEV and capability Changes serialize through the one root custodian.
- **`eslint.config.mjs` is shared** with W6-04 T06, WVW-03 and W6-07 ([Wave VI group](../../wave-vi-first-playable/README.md), [Wave V](../../wave-v-writer/README.md)): edit on the landed tip, never overwrite a peer's entry.
- **Owner paths.** Fixes in a package are limited to the named finding lines; capability owners keep their package contracts.

## Execution

One coordinator, serial T01 → T06. Proposed branch `change/mono-d01-06-rule-enforcement`, linked worktree, normal guard/join lock/archive/retirement. No installs, services or paid calls.

## Proof and closure

[PROOF](PROOF.md). Full CI, pruned installs, image builds and DB integration are NOT RUN (acceptance lead). After join the planner records the per-rule final severity in the group README and D01-07's CHANGE.
