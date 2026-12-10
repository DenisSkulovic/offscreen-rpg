# ENT-D01 | Guidance carried over from the app notes

**Standing:** advisory input distilled from the four notes in [docs/Denis_stuff_dont_delete](../../../../../../docs/Denis_stuff_dont_delete/); not ratified. Full cross-cutting set: [APP-AND-MONOREPO-GUIDANCE](https://github.com/DenisSkulovic/offscreen-rpg/blob/19ffdc5b582d09126b9a091a15eb48aa176fd39d/work/undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md). Parent: [README](PROPOSAL.md).

- The notes place **commerce** as its own package family (pricing, billing, entitlements, usage) outside the API app; payment operations and pricing calculations must not live in the API or worker.
- **Customer spending limits are commerce/business logic**; the worker and transport enforce none of it. Entitlements answer *may this plan or grant use this capability*; keep that separate from *how much may be spent* (usage) and from resource authorization ([AUTHZ-D01](https://github.com/DenisSkulovic/offscreen-rpg/blob/3d1c7b381e3695fa0bbcf0a10d042e2837d43f33/work/designs/archive/authz/README.md)), or decide explicitly to merge.
- Domain operations, not routes, must consult entitlements (a worker invoking the same operation cannot bypass them).
- Transport-agnostic package: no Nest, Express, Next.js or Kubernetes dependencies.
