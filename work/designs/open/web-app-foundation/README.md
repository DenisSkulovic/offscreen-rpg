# WEB-D01 | Web app production foundation

**Standing:** E1 candidate published, opened 2026-12-03. Not ratified, ready or commissioned. [Operational web host candidate](E1-DRAFT.md). No source change is authorized by this file.
**App:** `apps/web` · **Entry:** main `a202807a1`.

## Target

A production-grade Next.js server pod with no product pages. Pages and routes are content that arrives with features. Foundation covers: process start/stop and graceful shutdown, health/readiness, configuration and env validation, logging/observability, security headers and request admission, session/auth plumbing, build/container image, Kubernetes manifest contract, and test harness.

## Out of scope

Product pages, screens and feature components. Domain logic (belongs in packages). Final residual cleanup is *part* of this design: the current `app/(authenticated)/*`, `sign-in`, and `src/components/*` are suspected leftovers to classify keep/remove.

## Inputs (raw, unratified — ChatGPT responses pasted by the owner)

- [what_does_a_nextjs_app_look_inside_1.md](../../../../docs/Denis_stuff_dont_delete/what_does_a_nextjs_app_look_inside_1.md) — lean composition-root model, route vs screen, lifecycle, rules.

- Carried-over industry guidance: [GUIDANCE](GUIDANCE.md) (advisory, from the owner's ChatGPT notes); cross-cutting: [APP-AND-MONOREPO-GUIDANCE](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md).

## To decide in this design

1. Residual inventory of `apps/web` (keep / remove / move to a package). 2. Target skeleton layout. 3. Lifecycle and health contract. 4. Config/env schema. 5. Auth/session boundary vs the API. 6. Container + k8s contract. 7. Foundation proof (what must pass before any feature lands).

## Status log

- 2026-12-03 — [E1 construction register](../../../changes/open/web-app-foundation/README.md) prepared for owner cross-design reconciliation and subsequent independent review; H1 standalone; no commission.

- 2026-12-03 — [E1 operational host candidate](E1-DRAFT.md) refined at `9b6cb2371`; [H1 focused proposal](../../../changes/open/web-d01-h1-config-admission/CHANGE.md) preserves the existing profile contract. No full E1 ratification, readiness, commission or live authorization.

- 2026-12-03 — owner ratified the UI placement: screens and design system live in a new `web` package family (`@offscreen/design-system`, `@offscreen/<capability>-web`), separate from server packages, reaching the API over HTTP. Binding text: [architecture boundaries](../../../../.agents/rules/architecture-boundaries.md#the-web-family--browser-side-packages-owner-decision-2026-12-03). Remaining design item: residual inventory of `apps/web` and the first `authn-web` extraction.
- 2026-12-03 — stub created. Next: inventory residuals in `apps/web` against the target, then draft the design.
