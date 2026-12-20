# ILL-01 | One asynchronous fal image job, sent at most once, with a scripted twin

**Type:** Feature
**State:** In progress
**Blocked:** no
**Parent:** [ILL-E1](../EPIC.md)
**Target branch:** `implementation/image-generation`
**Branch:** `change/ill-01-image-provider`
**Selected by:** owner, 2026-12-20 (initiative selection: "build the reusable provider adapter, scripted lifecycle and independent source work immediately")

## Outcome

`@offscreen/images` meets PIX-1 to PIX-22: a live fal generator whose submission sends at most once with its caller's permit and never through a client retry or backup host, one-request status and result reads, trusted bounded acquisition and JPEG/PNG validation, and a scripted generator with the same lifecycle. Its specification tests pass offline.

## Requirements

- **Kind of change:** requirements change (a new component).
- **Requirements built to:** [Images](../../../../../packages/ai/images/REQUIREMENTS.md) PIX-1 to PIX-22, under [financial integrity: dispatch](../../../../../docs/system/financial-integrity.md#required-behavior) and [durability: unknown outcomes](../../../../../docs/system/durability-and-recovery.md#required-behavior), unchanged.
- **Open questions:** OD-3 (live settlement evidence) decides whether live generation can ever be enabled; it does not change this package, which reports live charges as `unresolved`.

## Scope

- **In scope:** `packages/ai/images` and its one dependency.
- **Out of scope:** Usage composition, the durable record, the Workflow, storage keys and publication (ILL-02); configuration from the environment (ILL-03).
- **Investigated source:** `@fal-ai/client` 1.11.0 (`queue.js`, `request.js`, `retry.js`, `backup-domain.js`, `response.js`, `config.js`); fal's queue, inference, pricing, media-expiration, usage and requests-by-endpoint pages; `packages/ai/models` (the permit-first transport pattern); `packages/foundation/object-storage`.
- **Removed or replaced:** nothing.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                                                                                                |
| ------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Product       | unchanged   | the provider capability adds no participant-visible behavior; ILL-02 changes [reading and choosing](../../../../../docs/product/experience/reading-and-choosing.md) |
| System        | unchanged   | the package meets the existing dispatch and unknown-outcome guarantees                                                                                              |
| Component     | changed     | new [Images requirements](../../../../../packages/ai/images/REQUIREMENTS.md)                                                                                        |
| Related pages | unchanged   | Usage is source-agnostic already (USG-45); object storage is untouched                                                                                              |

## Plan

Requirements, then the specification tests against an empty stub (they fail), then the request and quote, the guarded fetch, the live generator, acquisition and validation, the scripted generator, and the README's provider configuration guide.

## Verification plan

- **Acceptance criteria:** a 502, 503, 504, 429 or transport failure on submit is one request and `unknown`; a refused permit is no request and `not_sent`; `COMPLETED` with an error is `failed`; an untrusted image URL is never fetched.
- **Checks:** `pnpm --filter @offscreen/images build`, `test:run`, `eslint src test`, `pnpm check:structure`.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | 700            | 0                | see closure  |                |
| Tests         | 700            | 0                | see closure  |                |
| Documentation | 350            | 0                | see closure  |                |

## Progress

Built and tested on the issue branch. The structure gate's only findings are the package's exports having no consumer yet, which ILL-02 resolves; the issue therefore merges into the epic branch, not `main`. Next: independent diff review.

## Verification record

At the issue branch tip, WSL2 Ubuntu 24.04, Node 24.19.0, offline:

- `pnpm --filter @offscreen/images build`: PASS.
- `node --test test/unit/*.test.mjs test/public/exports.test.mjs` in `packages/ai/images`: PASS, 56 of 56. Before implementation, 55 of 56 failed against a stub (the export-surface test passed).
- `pnpm exec eslint src test --max-warnings 0` in `packages/ai/images`: PASS.
- `pnpm check:structure`: FAIL only on Knip's unused `createImageGenerator` and its exported types (no consumer before ILL-02); no other finding.
- Live fal calls: NOT RUN, not authorized.
