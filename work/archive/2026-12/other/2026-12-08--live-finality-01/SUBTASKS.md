# LIVE-FINALITY-01 tasks

- **T01** `packages/ai/models/src/execution/openrouter-generation.ts` — qualified receipt fields and terminal completion rules.
- **T02** `packages/domain/story-play/src/writing/steps/{generate-step,binding,settle}.ts`, `packages/ai/models/src/execution/live-receipt.ts` — exchange-bound final charge authentication.
- **T03** `packages/domain/story-play/test/integration/live-finality-qualification.integration.ts` — transport-to-settlement integration proof.
- **T04** `infra/development/reconcile-held-openrouter-generation.mjs` (`pnpm dev:play reconcile-held-openrouter-generation`) — authenticated supplier lookup from stored attempt route facts; dry-run default.
