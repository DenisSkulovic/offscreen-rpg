# API-D01 | API app production foundation

**Standing:** stub, opened 2026-12-03. Not ratified, ready or commissioned. No source change is authorized by this file.
**App:** `apps/api` · **Entry:** main `a202807a1`.

## Target

A production-grade NestJS API pod with no feature routes. Routes are content that arrives with features. Foundation covers: bootstrap and composition root, config/env schema, validation and error model, auth/guard plumbing, health/readiness, graceful shutdown and database lifecycle, logging/tracing, versioning and OpenAPI wiring, container image, Kubernetes manifest contract, and test harness.

## Out of scope

Feature controllers and domain services (belong in domain packages). Residual cleanup is *part* of this design: `modules/auth/identity*`, `legacy-document-modes` and `identity-poc-open-access` tests, and `auth.generate.ts` are suspected leftovers to classify keep/remove.

## Inputs (raw, unratified — ChatGPT responses pasted by the owner)

- [what_does_nestjs_app_look_like_inside_1.md](../../../../docs/Denis_stuff_dont_delete/what_does_nestjs_app_look_like_inside_1.md) — API as entry point/transport/composition root, request path, lifecycle, sizing.

- Carried-over industry guidance: [GUIDANCE](GUIDANCE.md) (advisory, from the owner's ChatGPT notes); cross-cutting: [APP-AND-MONOREPO-GUIDANCE](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md).

## To decide in this design

1. Residual inventory of `apps/api` (keep / remove / move to a package). 2. Target skeleton layout. 3. Bootstrap and lifecycle contract. 4. Config/env schema. 5. Cross-cutting pipeline (auth, validation, errors). 6. Container + k8s contract. 7. Foundation proof.

## Status log

- 2026-12-03 — stub created. Next: inventory residuals in `apps/api` against the target, then draft the design.
