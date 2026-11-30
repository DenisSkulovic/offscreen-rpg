# IF-E1-09 | source map

Verified `e4d5f24bf6ad45602f053cf72a20d4af676d3efc` via unchanged executable snapshot `f0f842241e1787b22faf89bf257f5e42325e9d83`; local working trees unobserved.

`packages/story-engine/src/storyteller/budget.ts::dispatch` marks dispatched under shared lock but new exact bound identity and current plan needed. `packages/story-engine/src/storyteller/window-accounting.ts::markUsageWindows` reserve-time limitation; new timestamp recheck explicit. `packages/db/src/transaction/execute.ts` commit-unknown category. [CUSTODY-CONSTRUCTION §4](../CUSTODY-CONSTRUCTION.md).
