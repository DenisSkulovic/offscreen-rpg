# WVW-05 | Proof

All NOT RUN at planning.

| Gate | Before | Content |
| --- | --- | --- |
| G01 source | Join | `pnpm --filter @offscreen/agents build`, `typecheck`, `test` (existing suites unchanged except the cap-literal rewrite; turn-closure passes with the `@mastra/` ban); `pnpm --filter @offscreen/models test` (unchanged consumer); module-graph shows no new violation |
| FND-Q2 | Join | Classification of every Mastra error type at the pin (offline, T01) |
| Effect custody | Join | Through `createLocalToolInvoker`: cancellation before and after commit, a throw after commit, output over the limit after commit, defaulted-field custody, unknown, unsafe and duplicate keys, a pinned-version intent digest, and `effectKey` reaching local write operations. The existing `bindLocalTool` suite is unchanged. |
| Workflow bundle | Step 5 | Mastra stays out of Workflow closures (owner: step 5 coordinator) |
