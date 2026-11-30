# IF-E1-04 | source map

Verified `5d2e36946ad2e9237a445d86e64c5d41bd7d001c` via unchanged executable snapshot `f0f842241e1787b22faf89bf257f5e42325e9d83`; local working trees unobserved.

`packages/storyteller/src/providers/openrouter.ts::buildOpenRouterRequest,prepareOpenRouterWire,projectOpenAiStrictSchema` and `writer-round-transport.ts::prepareWriterRoundTransport` are legacy, not imports; reuse only equivalent logic, selected new projection. Installed `@ai-sdk/provider` 4.0.39 `language-model/v4/language-model-v4-call-options.ts`, `language-model-v4-prompt.ts`; AI SDK `generate-text.ts` sends responseFormat on every step. Actual pinned SDK specimen remains narrow PASS.

IR-H02 contract anchor: [WIRE-CONSTRUCTION §2.1](../../../../open/inference-foundation/WIRE-CONSTRUCTION.md#21-exact-approved-recipe-specimen-ir-h02). Data-only copies in 04/13 and pinned authority digest in 07; actual guarded execution consumes sourceDigest, not caller text. No new package/dependency edge.
