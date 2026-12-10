# LWP-D01 | Live Writer Progress

**Purpose:** progressive delivery of a writer turn: safe player progress, an authorized durable developer timeline, and ephemeral developer previews. Committed state comes from GET only, and no execution or acceptance follows from a partial chunk.

**Current candidate:** [E2-CANDIDATE.md](E2-CANDIDATE.md): Nest `@Sse` + EventSource, Redis Pub/Sub on a dedicated subscriber, reconcile on (re)connect and heartbeat, 2 s polling fallback, bounded limits, Models preview-sink amendment. Shared contracts are in the [central convergence](../CONVERGENCE.md) (§4 evidence and retention, §10 proof).

**Standing:** owner-launched 2026-12-05 as Wave VI Track 4; separately owned from [DWB-D01](../story-workbench/PROPOSAL.md). Independently defended (review C) and ratified by the owner 2026-12-06 at `7aa286d42` (scope: design and canon promotion and construction planning). Not commissioned or implemented. No source construction, provider call, deployment or migration is authorized.

**Open gates:** Models acceptance and exact-pin proof of the preview sink before paid streaming; Redis ACL isolation proof; counterpart agreement (DUR, FSX, AUTHZ, DWB); measured volumes before any limit. Inherited unchanged: preview is never acceptance, one terminal outcome, single-consumer projection (LLM-PF-H01), [inference](../../../../../../docs/technical/platform/inference.md) gates, USG monetary custody and AUTHZ G-AUTHZ-01–04.

**Related:** [historical retention direction](../story-workbench/HISTORY-RETENTION-DIRECTION.md) (owner direction: replay expiry never deletes durable evidence).

**Provenance:** promoted from the [historical backlog entry](https://github.com/DenisSkulovic/offscreen-rpg/blob/19ffdc5b582d09126b9a091a15eb48aa176fd39d/work/designs/backlog/agent-streaming/README.md) by owner launch. Wave IV deferred agent-level streaming until a product consumer existed; first-story progress and the developer workbench are that consumer. Earlier drafts, including the E1 candidate and the [E1 AGT-D01/CTX-D01 deferral notes](https://github.com/DenisSkulovic/offscreen-rpg/blob/cc7200fd7/work/designs/open/agent-execution/E1-DRAFT.md), are in Git: [E1 draft at `a86e04ecc`](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/open/agent-streaming/E1-DRAFT.md).
