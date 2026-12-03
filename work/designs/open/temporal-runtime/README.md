# TMP-D01 | Temporal runtime renewal

**Standing:** proposed design candidate, opened 2026-12-03. See [DESIGN](DESIGN.md). Not ratified, Ready or commissioned; no source change is authorized. **Existing package:** `packages/foundation/temporal-runtime` (`@offscreen/temporal-runtime`; ~466 lines in `src/` — `client.ts` 100, `host.ts` 364 — plus unit and native integration tests and a `verification/` folder; counted 2026-12-03). **Kind:** review, then simplify or redesign only what the review justifies. The owner wants this package properly designed; it is the foundation the [worker](../worker-pod/README.md) and [agents](../agents/README.md) stand on. Not a demolish-by-default: the source notes say keep the legitimate connection-cleanup and namespace safeguards.

## Target

A small, trustworthy integration with the official Temporal TypeScript SDK (`1.24.0` at entry): client connection for starters (API, web-triggered flows) and worker hosting for execution roles, with correct connection ownership. It centralizes only genuine reusable connection, configuration and lifecycle concerns; it does not reimplement what the SDK already guarantees and does not become a job-execution framework.

## Boundaries and known coupling

- **Consumers (manifests):** `apps/worker`, `packages/ai/agents`. Depends on `@offscreen/config`; SDK packages `@temporalio/client`, `worker`, `activity`, `workflow`.
- Domain packages define workflows and activities; this package never owns business logic. The worker app registers them ([WRK-D01](../worker-pod/README.md)); Agents needs a workflow-safe boundary ([AGT-D01](../agents/README.md)).
- Exact import split between client-only and worker-only code must stay (browser/API must not pull in the native worker).

## Method

1. Inventory what `host.ts` and `client.ts` do, line by line, against what the native SDK already provides (keep / simplify / remove, with evidence).
2. Test the specific concerns in [GUIDANCE](GUIDANCE.md) against the code.
3. Redesign small and readable; migrate the two consumers; retire old surface only in a separately authorized step.

## Existing material (inputs, not blueprints)

- Source and tests under `packages/foundation/temporal-runtime/` and its [README](../../../../packages/foundation/temporal-runtime/README.md).
- Carried-over advisory guidance: [GUIDANCE](GUIDANCE.md); worker context in [worker guidance](../worker-pod/GUIDANCE.md); cross-cutting [APP-AND-MONOREPO-GUIDANCE](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md).
- Pre-demolition dossiers recoverable at `8e337b2eeac313f990cd15f4e53374b700c7523d` (historical input only).

## To decide in this design

1. Keep one package or split client from worker hosting. 2. Whether to own a host wrapper at all, or expose only config/connection helpers. 3. Keep activity-only, workflow-only and combined workers supported (currently so). 4. Connection ownership and cleanup. 5. Namespace/environment safeguards worth keeping. 6. Shutdown settings reconciled with Kubernetes grace (see worker guidance). 7. Test and verification approach (native vs fakes; provider-free). 8. Task-queue naming and routing conventions.

## Status log

- 2026-12-03 — stub created; review items taken from worker note 2 and checked against current `host.ts` (activity-only and worker-only hosting already fixed; generation machinery and namespace safeguard open).
- 2026-12-03 — proposed [one-shot Worker ownership](DESIGN.md) after source/consumer review at `811a757af9a96dd31d7e787436a4ad3643c728b4`. Namespace helper confirmed; verification replacement retained via separate Client and fresh Worker. Pinned SDK and exhaustive census remain before construction.
- 2026-12-03 — [pinned SDK lifecycle and first evolution](SDK-LIFECYCLE.md) resolves the plain native Worker proposal at `0eac6c0da3dae9d62785922c24ef07b1ca23bf28`; initial plugin exclusion, later Agents compatibility gate, exact installed-version check and retirement census remain. Proposed, not ratified or commissioned.
- 2026-12-03 — [mainstream implementation reference review](REFERENCES.md) compares public source and records native-first simplicity criteria, coordinated with WRK-D01; no implementation commission.
