# MDL-D01 | Models renewal

**Disposition (2026-12-04):** superseded as a separate Design assignment by [AI-D01](https://github.com/DenisSkulovic/offscreen-rpg/blob/3d1c7b381e3695fa0bbcf0a10d042e2837d43f33/work/designs/archive/ai-foundation/README.md). Retained as historical input, including guidance and evidence; do not dispatch or independently redesign this scope. The historical standing and content below are not current authority.

**Historical standing:** stub, opened 2026-12-03. Not ratified, ready or commissioned; no source, schema, migration or deletion is authorized. **Existing package:** `packages/ai/models` (~35 TS/MJS files incl. tests; counted 2026-12-03). **Kind:** renewal. The current implementation is suspect generated code: extract the ideas and guarantees worth keeping, then redesign. Do not treat the current source or its CONTRACT as the default blueprint, and do not copy it forward by default.

**Foundation retirement disposition (2026-12-03):** the guarded paid-execution path, the inference native fixtures (`tools/verification/suites/packages/inference/**`, `test/native/typed-inference.workflow.ts`) and the `@offscreen/usage` edge are retired by the DB-led closure ([join order](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/designs/archive/database-foundation-renewal/CONSUMERS.md#3a-converged-retirement-join-order-corrected-2026-12-03-tracked-census-at-aee84903a)); pure routing, normalization, parsing and decimal/result utilities with independent tests remain. No permissive custody stub or unguarded provider. Durable records and unresolved provider-effect recovery obligations are preserved; the renewal below is otherwise unchanged.

## Target

Model configuration and authorized model calls: provider adapters, normalized usage, provider error and recovery handling, with spend authorization delegated to Usage and entitlements to Entitlements.

## Boundaries and known coupling

Depends on `@offscreen/usage`, `@offscreen/agents` and `@offscreen/config`; consumed by [Agents](../agents/README.md) callers and [Storyteller](../storyteller/README.md). Paid provider calls remain forbidden in automated tests.

## Method

1. Read the actual source and tests; list the *ideas and guarantees* it tries to provide (keep / drop / unsure), with evidence.
2. Check which of them are required by product or safety (financial, privacy, idempotency) versus accidental.
3. Redesign small and readable (see [package architecture](../../../undertakings/open/human-ownership-renewal/PACKAGE-ARCHITECTURE.md)); decide the migration of consumers and data; then retire the old source in a separately authorized step.

## Existing material (inputs, not blueprints)

- [`packages/ai/models/README.md`](../../../../packages/ai/models/README.md) and `CONTRACT.md` there.
- Pre-demolition dossiers recoverable at `8e337b2eeac313f990cd15f4e53374b700c7523d` (historical input only).

- Carried-over industry guidance: [GUIDANCE](GUIDANCE.md) (advisory, from the owner's ChatGPT notes); cross-cutting: [APP-AND-MONOREPO-GUIDANCE](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md).

## To decide in this design

1. Surviving ideas (config, adapters, normalized usage, recovery). 2. Dependency direction against Agents and Usage (remove cycles). 3. Provider abstraction depth (use the AI SDK, build less). 4. Ambiguous provider-effect handling. 5. Public surface and fakes for tests.

## Status log

- 2026-12-03 — stub created.
