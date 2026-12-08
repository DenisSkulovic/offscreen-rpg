# Entitlements

Pure constraint and entitlement semantics for inference metering. [Usage](../usage/README.md) owns provider expense, budget enforcement, transactional reserves, debits and physical persistence; budget allocation and window math live in [`@offscreen/usage/budgets`](https://github.com/DenisSkulovic/offscreen-rpg/tree/a7140548f60cfeb01a8589fe6ceec5663d937ebe/packages/commerce/usage/src/budgets). This package resolves capability permissions, restrictions, and (future) account grants—how platform, entitlement and restriction layers intersect. It never spends and never records provider expense.

Grant and platform-policy schema ownership remains **deferred** pending foreign-key reconciliation. **Service credits**, **subscriptions**, and **payments** are **not implemented** here.

## Selected next evolution

ENT-D01 E1 is owner-ratified, independently defended; [pure account eligibility contract](CONTRACT.md#selected-pure-account-eligibility-ent-d01-e1) is implemented as a pure, provider-free evaluator (`resolveEligibility`, root export `@offscreen/entitlements`) with offline unit tests; it has no real consumer, no operation grant and no funded activation, and native/integration gates remain held. The three legacy subpath exports below remain exact legacy realization. `@offscreen/usage/budgets` and former Usage runtime references above denote retired predecessor ownership, not a current import or active writer. No new dependency or database. No task-bound grant, actual lookup, provider dispatch, funding or source retirement. Future source construction: [ENT-D01-01](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-04--ent-d01-01-pure-eligibility/CHANGE.md); current eligibility evidence is not a credential. Preserve legacy source/tests; do not use host-time availability or optional legacy restrictions as current transactional authority.

## Source layout

```text
src/
  policy.ts            Schemas for entitlement, restriction and effective policy
  resolution.ts        Entitlement intersection and effective-policy resolver
  dispatch-authority.ts Storyteller dispatch registry and entitlement capture
  eligibility.ts       Strict pure account-eligibility evaluator (no I/O, explicit time)
  index.ts             Root export: resolveEligibility and its types
```

| Public export subpath | Module | Responsibility |
| --- | --- | --- |
| `@offscreen/entitlements` | `index.ts` / `eligibility.ts` | Pure account eligibility: `resolveEligibility(request, currentAuthority, decisionTime)` and its types ([contract](CONTRACT.md#selected-pure-account-eligibility-ent-d01-e1)) |
| `@offscreen/entitlements/policy` | `policy.ts` | Strict V1 policy shapes, limits, windows and funding vocabulary |
| `@offscreen/entitlements/resolution` | `resolution.ts` | Intersect platform, entitlement and restrictions into `EffectiveUsagePolicy` |
| `@offscreen/entitlements/dispatch-authority` | `dispatch-authority.ts` | Dispatch route registry validation and storyteller authority capture |

Compiled emit paths remain `dist/src/<module>.js` for the four public entrypoints and `build/test/unit/*.test.js` for offline tests (tests are not part of `dist`).

## Entitlement intersection

`resolveEffectiveUsagePolicy()` validates every authority layer, refuses when any contributor is disabled, intersects allowed routes and funding modes (restrictions only narrow), takes the minimum of each numeric or microusd string limit with provenance, and pins inherited windows with source labels. Restrictions cannot grant capability that entitlement omitted.

## Commands

From this package directory (workspace deps required):

```bash
pnpm run build
pnpm run typecheck
pnpm test
```

`pnpm test` compiles `src` and `test` into `build/` and runs `node --test build/test/unit/*.test.js`.
