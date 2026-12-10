# Documentation

This folder holds the maintained documentation: specifications that stay current for the life of the product, and the guides and procedures for working on it. Work in progress (design proposals, epics, issues) lives in [work](../work/README.md). Process and coding standards live in [WORKFLOW](../WORKFLOW.md), [AGENTS](../AGENTS.md) and [`.agents/`](../.agents/README.md). The [process model](../WORKFLOW.md#artifacts) defines each artifact class.

## Specifications

These are normative. Code and tests are judged against them, and code cannot override them.

| Folder | Standard name | Holds |
| --- | --- | --- |
| [product/](product/README.md) | Product requirements (PRD; ISO/IEC/IEEE 29148 StRS) | What the product does for its users: capabilities, rules and experience, in the [product document types](../.agents/rules/product-documentation.md). Start with the [vision](product/foundations/vision.md). |
| [system/](system/README.md) | System requirements (29148 SyRS / SRS) | System-wide guarantees, one document per concern, in the [technical document types](../.agents/rules/technical-documentation.md). |

Component requirements live beside each package, in its `REQUIREMENTS.md` or the `## Requirements` section of its README ([where requirements live](../REPOSITORY-STRUCTURE.md#where-requirements-live)).

## Supporting documentation

| Folder | Standard name | Holds |
| --- | --- | --- |
| [architecture/](architecture/README.md) | Architecture description (ISO/IEC/IEEE 42010) | The binding design for structure, in the [architecture views](../.agents/rules/architecture-documentation.md). |
| [decisions/](decisions/README.md) | Decision records (ADRs) | One accepted architecture or product choice each, in the [decision record format](../.agents/rules/decision-records.md). Immutable; superseded, not rewritten. |
| [guides/](guides/README.md) | How-to guides | Tasks in your own checkout or workstation, in the [operations document types](../.agents/rules/operations-documentation.md). |
| [runbooks/](runbooks/README.md) | Runbooks | Operating one environment on one trigger, in the [operations document types](../.agents/rules/operations-documentation.md). |

## Elsewhere

| Question | Start here |
| --- | --- |
| Where is the code? | [Web](../apps/web/README.md), [API](../apps/api/README.md), [Worker](../apps/worker/README.md), [packages](../packages/README.md), [infrastructure](../infra/README.md) |
| What is demonstrated today, and what comes next? | [STATUS](../STATUS.md), [ROADMAP](../ROADMAP.md), [selection](../work/QUEUE.md) |
| Which architecture rules bind new code? | [Architecture laws](../.agents/rules/architecture-boundaries.md) |

## Reading boundaries

- Documentation does not authorize deployment, migration, paid model calls, data mutation or new construction. A historical successful run is not proof of current readiness.
- The December 2026 repository reset retired the previous game implementation and its technical architecture; product intent is preserved. Do not reconstruct retired implementations from old documentation. The [pre-reset documentation tree](https://github.com/DenisSkulovic/offscreen-rpg/tree/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs) and the [reset record](https://github.com/DenisSkulovic/offscreen-rpg/blob/19ffdc5b582d09126b9a091a15eb48aa176fd39d/work/undertakings/open/human-ownership-renewal/RESET-RECORD.md) are historical reference, not a second active specification.
