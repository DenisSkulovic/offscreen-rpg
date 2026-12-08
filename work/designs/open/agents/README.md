# AGT-D01 | Agents renewal

**Disposition (2026-12-04):** superseded as a separate Design assignment by [AI-D01](https://github.com/DenisSkulovic/offscreen-rpg/blob/3d1c7b381e3695fa0bbcf0a10d042e2837d43f33/work/designs/archive/ai-foundation/README.md). Retained as historical input, including guidance and evidence; do not dispatch or independently redesign this scope. The historical standing and content below are not current authority.

**Historical standing:** stub, opened 2026-12-03. Not ratified, ready or commissioned; no source, schema, migration or deletion is authorized. **Existing package:** `packages/ai/agents` (~29 TS/MJS files incl. tests; counted 2026-12-03). **Kind:** renewal. The current implementation is suspect generated code: extract the ideas and guarantees worth keeping, then redesign. Do not treat the current source or its CONTRACT as the default blueprint, and do not copy it forward by default.

**Foundation retirement disposition (2026-12-03):** the combined-host qualification harness (`verification/qualification*.mjs`, its integration test, the `qualify` script and the `@offscreen/temporal-runtime` devDependency) is retired by TMP-04 under AGT authority, and `@offscreen/temporal-runtime` itself is deleted ([TMP-D01](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/designs/archive/temporal-runtime/README.md), [join order](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/designs/archive/database-foundation-renewal/CONSUMERS.md#3a-converged-retirement-join-order-corrected-2026-12-03-tracked-census-at-aee84903a)). The package, `./workflow`, mission contracts and independent provider-free tests stay; the renewal below is otherwise unchanged and may use the native Temporal SDK directly. Old harness results are historical, not PASS.

## Target

A small generic agent-execution package: run an agent loop with tools and limits, durable under Temporal where needed. Domain-agnostic; Storyteller supplies definitions, tools and prompts.

## Boundaries and known coupling

Depends on `@offscreen/config` and `@offscreen/temporal-runtime`; consumed by Models (note: models also depends on agents, so check for a dependency cycle) and by [Storyteller](../storyteller/README.md). Informs the [worker](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/designs/archive/worker-pod/README.md) activity model.

## Method

1. Read the actual source and tests; list the *ideas and guarantees* it tries to provide (keep / drop / unsure), with evidence.
2. Check which of them are required by product or safety (financial, privacy, idempotency) versus accidental.
3. Redesign small and readable (see [package architecture](../../../undertakings/open/human-ownership-renewal/PACKAGE-ARCHITECTURE.md)); decide the migration of consumers and data; then retire the old source in a separately authorized step.

## Existing material (inputs, not blueprints)

- [`packages/ai/agents/README.md`](../../../../packages/ai/agents/README.md), its `verification/` folder; [AI family](../../../../packages/ai/README.md).
- Pre-demolition dossiers recoverable at `8e337b2eeac313f990cd15f4e53374b700c7523d` (historical input only).

- Carried-over industry guidance: [GUIDANCE](GUIDANCE.md) (advisory, from the owner's ChatGPT notes); cross-cutting: [APP-AND-MONOREPO-GUIDANCE](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md).

- Foundation under it: [TMP-D01 Temporal runtime renewal](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/designs/archive/temporal-runtime/README.md).

## To decide in this design

1. Which ideas survive (loop, tool dispatch, limits, workflow-safety, Vercel AI SDK use). 2. Workflow-determinism boundary. 3. Package split vs Models. 4. Public surface. 5. Test strategy without provider calls.

## Status log

- 2026-12-03 — stub created.
