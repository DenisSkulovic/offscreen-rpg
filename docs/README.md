# Documentation

The December 2026 repository reset retired the previous game implementation and its technical architecture. Product intent is preserved. New domain and application designs must be understood and reviewed before construction; do not reconstruct retired implementations from old documentation.

| Question | Start here |
| --- | --- |
| What game are we making? | [Product](product/README.md), [vision](product/foundations/vision.md) |
| What survives technically? | [Technical documentation](technical/README.md), [architecture overview](architecture/README.md) |
| What decisions still constrain us? | [Decision records](decisions/README.md), [architecture laws](../.agents/rules/architecture-boundaries.md) |
| Where is the code? | [Web](../apps/web/README.md), [API](../apps/api/README.md), [Worker](../apps/worker/README.md), [packages](../packages/README.md) |
| How do I work locally? | [Infrastructure](../infra/README.md), [runbooks](runbooks/README.md) (under reconciliation) |
| What is being designed next? | [Human Ownership Renewal](../work/undertakings/open/human-ownership-renewal/OVERVIEW.md), [designs](../work/designs/README.md), [work selection](../work/QUEUE.md) |
| What rules apply to engineering work? | [AGENTS](../AGENTS.md), [workflow](../WORKFLOW.md) |

## Reading boundaries

- Product documents describe intended behavior, not an implemented feature inventory. They are intentionally unchanged during this technical cleanup. Some technical links in them refer to retired pages.
- The technical index distinguishes reviewed foundations from application contracts still awaiting renewal. Read actual source, current package contracts and exact evidence before relying on an implementation. Older status summaries may describe retired source.
- The current designs are proposals unless separately ratified. Documentation and historical evidence do not authorize deployment, migration, paid model calls, data mutation or new construction.
- The retained infrastructure and runbooks are undergoing concurrent renewal. Use the actual checkout's commands, verify ownership, and respect refusal gates. A historical successful run is not proof of current readiness.

The [reset record](../work/undertakings/open/human-ownership-renewal/RESET-RECORD.md) explains the earlier source and work-corpus retirement. The [pre-documentation-reset tree](https://github.com/DenisSkulovic/offscreen-rpg/tree/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs) preserves the removed documentation and its original context. The historical material is reference, not a second active specification.
