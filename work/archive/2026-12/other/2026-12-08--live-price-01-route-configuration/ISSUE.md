# LIVE-PRICE-01 | Live financial route configuration

**State: SOURCE JOINED — ACCEPTANCE PENDING.** Compact direct PATCH Change. Owner authorized source join 2026-12-08. Candidate-bound acceptance at `b3100216d95282e2cdae5f88da36024570a8c097`. ChatGPT focused corrective confirmation PASS (exact JSON decimal microusd conversion; financial policy kept off OpenRouter wire). Joined `main` at `82977369e1d8a660a05ef7ec9dedc40f781e0f32` (includes lane predecessor `66b5d57f6989d554ad9d9c9c93c57ca3da965f34`). Repository qualification NOT RUN. No live expenditure or operational activation.

## Authority

| Item               | Value                                                                                                                                                                                  |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Owner commission   | Provider-free route configuration, quote arithmetic and native OpenRouter `max_price`; boundaries exclude Usage lane schema, spending permission and settlement receipts (2026-12-08). |
| Ratified design    | `a9f83aed8b154e122e3866c712308a86c10155a0` — [LOCAL-LIVE-CANDIDATE.md](../../../../designs/open/durable-agent-execution/LOCAL-LIVE-CANDIDATE.md) §3, LL-H02 route digest.              |
| Baseline inspected | `29f3df994016cc226d6988b3b78a7fef1673167c`                                                                                                                                             |
| Branch             | `change/live-price-01-route-configuration` (retired after join)                                                                                                                        |
| Worktree           | `/home/dskul/projects/offscreen-rpg--change-live-price-01` (retired after join)                                                                                                        |
| Accepted candidate | `b3100216d95282e2cdae5f88da36024570a8c097`                                                                                                                                             |

## Scope delivered

- Discriminated `scripted` / `live` writer routes; scripted historical `priceDigest` preserved.
- Live digest includes financial policy descriptors and native routing restrictions; wire sends only supported OpenRouter `provider` fields plus derived `max_price`.
- Conservative live quotes from `maxInputTokensPerStep`; API/Worker refuse `WRITER_ROUTE.transport` vs `MODELS_TRANSPORT` mismatch.

## Proof (provider-free, on accepted candidate)

| Check                                                  | Result                                                                                           |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `@offscreen/story-play` unit                           | PASS (339 tests at join)                                                                         |
| `apps/worker` `start.test.mjs`                         | PASS (10)                                                                                        |
| `apps/api` `story-routes.test.mjs`                     | PASS (7)                                                                                         |
| `@offscreen/models` `test:step-invoker`                | PASS (17); wire leak assertions for financial policy keys                                        |
| `infra/development/config.test.mjs` scripted/live play | PASS                                                                                             |
| `infra/development/config.test.mjs` full file          | **LIMITATION:** 1 unrelated observability CA certificate failure (not introduced by this Change) |

## Outstanding acceptance

- Independent focused diff review not performed on joined tree.
- Architectural acceptance and full repository qualification NOT RUN.
- LIVE-AUTH-01, LIVE-EVIDENCE-01 and operational live activation remain successor scope; `live-admission.ts` fence unchanged.
