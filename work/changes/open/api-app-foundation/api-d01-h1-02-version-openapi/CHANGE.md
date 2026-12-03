# API-D01-H1-02 | Native versioning and OpenAPI artifact

**Status: PROPOSED — pre-ratification planning record, NOT an implementation packet, Ready or commissioned.**  
**Repository:** `DenisSkulovic/offscreen-rpg` · **Source evidence:** `3cd49f2709648de54cf5f08e2f424d910be7080b` · **Proposed target:** `implementation/api-app-foundation` (not created).  
**Authority:** [API-D01 candidate](../../../../designs/open/api-app-foundation/README.md), [group register](../README.md); final reconciliation, independent design defense and owner ratification pending.  
**Prerequisites:** H1-01 source postcondition; H1 accepted; exact compatible Swagger release and schema dialect selected and reviewed.

The named scope below is for owner/committee reconciliation. File/symbol anchors are inspected evidence or explicitly proposed additions, not authorization to edit. After the design gate, finalize task cards, source map, proof fixtures and readiness for this precise scope; no implementation agent is assigned investigation or architecture choices.

## Intended delta

Native Nest URI versioning, no actual product route. `apps/api/src/bootstrap/configure-http.ts` setGlobalPrefix('api') today; add `enableVersioning({type: VersioningType.URI, defaultVersion:'1'})`; explicitly VERSION_NEUTRAL on `src/health/health.controller.ts` and `src/modules/auth/identity.controller.ts`, native raw auth literal remains unchanged. Versioned route only a test fixture; no alias, public `/api/v1` gateway routing or auth path rename. Preserve H1-01 error/validation behavior.

Proposed `src/bootstrap/configure-swagger.ts` uses compatible `@nestjs/swagger`, native `SwaggerModule.createDocument` after prefix/version setup; explicit request schema from owning Zod input (`io:'input'`) and output schema from owner, dialect/keyword compatibility proven, no custom converter or class-validator duplicate. Use generated JSON artifact in build/test/local context with no live DB/OAuth requirement; production routes only in actual artifact, test spec separate. Default docs off; explicit local dev opt-in only after security/CSP policy test, UI and raw JSON absent in release (not just UI hidden). Select exact env enablement and artifact command before tasks. `package.json` and lockfile only approved Swagger change; no global library migration or new doc generator. Existing API fixture test from H1-01 and actual health/me/auth tests establish routing and shape. No broad Next/Gateway rewrite; first real v1 feature owner activates segment-bounded routes.

## Proof and planner holds

Actual listening test fixture v1 success, unversioned/v2 absent, neutral existing health/me preserved, legacy auth native handler path unchanged; generated spec matches actual route, wire request/response, no fixture in production route/artifact, no credentials. Check generated OpenAPI version vs Zod 4 native JSON Schema conversion and representability; unsupported constraints documented explicitly, not fake spec. Release both docs endpoints inaccessible, no new public route. API build/typecheck/test + graph + exact artifact test once selected. Select pinned compatible Swagger version from native peer metadata and installed lockfile, ensure package closure and serialize lockfile joins with all app/OBS/AuthN owners. Planner not executor selects test fixture and artifact path. No dependency install, code or proof yet.
