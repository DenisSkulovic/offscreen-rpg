# IF-E1-05 | source map

Verified `5d2e36946ad2e9237a445d86e64c5d41bd7d001c` via unchanged executable snapshot `f0f842241e1787b22faf89bf257f5e42325e9d83`; local working trees unobserved.

Legacy `packages/storyteller/src/providers/openrouter.ts::responseGenerationId,createOpenRouterProvider,usdToMicrousd` and `writer-round-transport.ts` provide context, not reused transport. Pinned provider V4 result includes `request`, `response`, `providerMetadata`, raw usage; deliberately omit. Native usage and generation ID parsed before result; actual provider identity not inferred from SDK response defaults.
