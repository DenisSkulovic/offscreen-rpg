# Usage policy

Pure constraint and allocation semantics for inference metering. [Usage custody](../usage-custody/CONTRACT.md) owns transactional reserves, debits and physical persistence; this package calculates what limits apply and how independent budgets intersect—it never spends.

## Source layout

```text
src/
  usage-policy.ts              Schemas for entitlement, restriction and effective policy
  usage-policy-resolution.ts   Entitlement intersection and effective-policy resolver
  dispatch-authority-policy.ts Storyteller dispatch registry and entitlement capture
  budget-policy.ts             Public barrel re-exporting budget allocation surface
  budget/
    budget-types.ts            Budget scope, selector, metric and snapshot V1 shapes
    allocation-plan.ts         Independent budget matching, merging and canonical plan JSON
    window-semantics.ts        Fixed and rolling window period math
```

| Public export subpath | Module | Responsibility |
| --- | --- | --- |
| `@offscreen/usage-policy/usage-policy` | `usage-policy.ts` | Strict V1 policy shapes, limits, windows and funding vocabulary |
| `@offscreen/usage-policy/usage-policy-resolution` | `usage-policy-resolution.ts` | Intersect platform, entitlement and restrictions into `EffectiveUsagePolicy` |
| `@offscreen/usage-policy/dispatch-authority-policy` | `dispatch-authority-policy.ts` | Dispatch route registry validation and storyteller authority capture |
| `@offscreen/usage-policy/budget-policy` | `budget-policy.ts` | Budget types, allocation plan resolver, window helpers |

Compiled emit paths remain `dist/src/<module>.js` for the four public entrypoints and `dist/test/unit/*.test.js` for offline tests.

## Entitlement intersection

`resolveEffectiveUsagePolicy()` validates every authority layer, refuses when any contributor is disabled, intersects allowed routes and funding modes (restrictions only narrow), takes the minimum of each numeric or microusd string limit with provenance, and pins inherited windows with source labels. Restrictions cannot grant capability that entitlement omitted.

## Independent budget allocation

`resolveUsageAllocationPlan()` validates trusted classification and grant binding, requires the complete current scope snapshot vector, collects legacy effective-policy windows plus selector budgets, matches exact selector dimensions, merges compatible duplicate budget ids by minimum limit, and emits a deterministically sorted plan with envelope reservations. Overlapping budgets on the same stable key intersect; incompatible revision, metric, period or selector semantics deny.

## Fixed and rolling windows

`periodAt()` maps a window definition to either a fixed anchor-aligned half-open interval (`[startMs, endMs)`) or a rolling cutoff relative to `nowMs`. `containsDispatch()` tests dispatch timestamps against that period; fixed windows exclude the period end, rolling windows include `nowMs` and exclude the cutoff.

## Microusd and overlapping limits

`maxMicrousdPerOperation` is an integral decimal string (not a float). Policy intersection compares microusd with `bigint` minima. Allocation plan limits use the same string form; overlapping compatible definitions keep the smaller ceiling.

## Commands

From this package directory (workspace deps required):

```bash
pnpm run build
pnpm run typecheck
pnpm test
```

`pnpm test` runs `build` then `node --test dist/test/unit/*.test.js`.