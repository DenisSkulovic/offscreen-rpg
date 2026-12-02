# Entitlements

Pure constraint and entitlement semantics for inference metering. [Usage custody](../usage/CONTRACT.md) owns transactional reserves, debits and physical persistence; budget allocation and window math live in [`@offscreen/usage/budgets`](../usage/src/budgets/). This package resolves what limits apply and how platform, entitlement and restriction layers intersect—it never spends.

## Source layout

```text
src/
  policy.ts            Schemas for entitlement, restriction and effective policy
  resolution.ts        Entitlement intersection and effective-policy resolver
  dispatch-authority.ts Storyteller dispatch registry and entitlement capture
```

| Public export subpath | Module | Responsibility |
| --- | --- | --- |
| `@offscreen/entitlements/policy` | `policy.ts` | Strict V1 policy shapes, limits, windows and funding vocabulary |
| `@offscreen/entitlements/resolution` | `resolution.ts` | Intersect platform, entitlement and restrictions into `EffectiveUsagePolicy` |
| `@offscreen/entitlements/dispatch-authority` | `dispatch-authority.ts` | Dispatch route registry validation and storyteller authority capture |

Compiled emit paths remain `dist/src/<module>.js` for the three public entrypoints and `dist/test/unit/*.test.js` for offline tests.

## Entitlement intersection

`resolveEffectiveUsagePolicy()` validates every authority layer, refuses when any contributor is disabled, intersects allowed routes and funding modes (restrictions only narrow), takes the minimum of each numeric or microusd string limit with provenance, and pins inherited windows with source labels. Restrictions cannot grant capability that entitlement omitted.

## Commands

From this package directory (workspace deps required):

```bash
pnpm run build
pnpm run typecheck
pnpm test
```

`pnpm test` runs `build` then `node --test dist/test/unit/*.test.js`.