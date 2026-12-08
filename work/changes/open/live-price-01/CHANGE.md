# LIVE-PRICE-01 | Live financial route configuration

**State:** IMPLEMENTED — ACCEPTANCE PENDING (candidate branch published; not merged to `main`).  
**Kind:** PATCH.  
**Branch:** `change/live-price-01-route-configuration`.  
**Baseline commissioned:** `29f3df994016cc226d6988b3b78a7fef1673167c`.  
**Design:** `a9f83aed8b154e122e3866c712308a86c10155a0` ([LOCAL-LIVE-CANDIDATE](../../../designs/open/durable-agent-execution/LOCAL-LIVE-CANDIDATE.md) §3, LL-H02 route digest).

## Owner commission (summary)

Provider-free implementation in a dedicated Change worktree. Extend writer route configuration into explicit `scripted` and `live` variants; preserve scripted historical `priceDigest`; compute live digest from validated route, token bounds, caps and routing/billing restrictions; conservative live quote from `maxInputTokensPerStep` and effective output ceiling; derive OpenRouter native `max_price` and strict routing from the same unit prices; refuse API/Worker startup on `WRITER_ROUTE.transport` vs `MODELS_TRANSPORT` mismatch. Boundaries: route policy, quote arithmetic, native routing only — not Usage lane schema, spending permission, or settlement receipts.

## Scope delivered

- `packages/domain/story-play/src/writing/route-policy.ts` — discriminated routes, digest split, `openRouterProviderRouting`, microusd conversion.
- `packages/domain/story-play/src/writing/steps/binding.ts` — live input ceiling for quotes.
- `apps/worker/src/roles/story-play.ts` — live native routing composition.
- `apps/api` and `apps/worker` env schemas — transport/route agreement.
- `infra/development/scripted-route.json` — explicit `transport: scripted`.
- Focused tests: `usage-binding.test.ts`, `execution-activities.test.ts`, `step-invoker.test.ts`, `config.test.mjs`, worker/API startup tests.

## Proof (provider-free, executed on candidate branch)

| Check | Command / artifact | Result |
| --- | --- | --- |
| Story Play unit | `pnpm --filter @offscreen/story-play test` | PASS (337 tests) |
| Worker startup | `apps/worker` `start.test.mjs` | PASS (10 tests) |
| API story config | `apps/api` `story-routes.test.mjs` | PASS (7 tests) |
| Step invoker offline | `pnpm --filter @offscreen/models test:step-invoker` | PASS (17 tests) |
| Dev launcher scripted/live | `infra/development/config.test.mjs` scripted + live play tests | PASS |
| Dev config full file | `infra/development/config.test.mjs` full run | **LIMITATION:** 1 failure — observability CA certificate validity in an unrelated structural-projection test (not introduced by this Change) |

Wire proof: prepared and sent request bodies match; `provider` carries only native OpenRouter routing plus derived `max_price`; internal financial policy descriptors do not appear on the wire.

## Outstanding review / acceptance

- Independent focused diff review before integration (compact direct route; not yet performed).
- Repository qualification and architectural acceptance not claimed.
- No merge to `main` until owner-directed join.
- Concurrent Changes (LIVE-LANE-01, LIVE-AUTH-01, LIVE-EVIDENCE-01) remain separate; serialize shared-file edits at join.

## Receipt anchor (publish candidate)

Update after each publish push to `change/live-price-01-route-configuration`:

- **Published candidate SHA:** `12873b82c79392060624a220c7952356ae7d8bf4` on `origin/change/live-price-01-route-configuration` (implementation receipt at parent `e0c5f6278`).
- **Selected live fixture `priceDigest` and native `provider` object:** recorded in join handoff / review message from `openRouterProviderRouting` on the qualified live route fixture.