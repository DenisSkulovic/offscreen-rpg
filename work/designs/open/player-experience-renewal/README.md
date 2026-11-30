# Player Experience Renewal | E1 Product Surface Foundation

**Standing:** OPEN, owner-selected 2026-11-30. Initial scope/direction candidate, not independently defended, ratified, implementation-ready or commissioned. **Owner:** product owner; designer/planner: owner-assigned ChatGPT; future implementation client preference: Cursor. **Baseline:** [main `0de76fc3ac46471cca3ef160228429b3450009e3`](https://github.com/DenisSkulovic/offscreen-rpg/commit/0de76fc3ac46471cca3ef160228429b3450009e3). Read-only GitHub; local dirty paths and rendered app unobserved. **Next decision:** design My Stories as its own environment, after the Home and global navigation workshop. **Review trigger:** next space-by-space workshop (target 2026-12-01, not a deadline); architecture defense only after the product map, specimens and source seams are coherent.

## Why now

The owner explicitly reactivates the deferred player-experience investigation with unresolved backend integration excluded from the selected independent slice. The goal is a serious, thoughtfully designed authenticated product, not cosmetic POC cleanup or a comprehensive frontend rewrite. Establish a coherent low-resolution product and implement a useful skeleton; later cycles deepen individual environments with minimal shared-file interference. The unauthenticated entrance is not the focus. Continue First Playable Campaign independently without adding a visual-redesign milestone gate.

**Posture:** clean-slate product composition, selective reuse of accepted behavior and infrastructure, evolutionary cutover inside `apps/web`. No second production web host, blanket legacy deletion, or new framework assumption. Next.js E1 is accepted at source scope, not full native qualification; preserve its identity/transport/operation fences and deferred C2 proof. Existing canonical product constraints bind until explicitly ratified changes are promoted.

| Read | Responsibility |
| --- | --- |
| [SCOPE](SCOPE.md) | Proposed E1 outcome, physical realization boundary, exclusions, source anchors and exit proof |
| [HORIZON](HORIZON.md) | Low-resolution surrounding product map, future design slices, ownership and seams |
| [PRODUCT](PRODUCT.md) | Product-wide map, journey semantics and decision status |
| [HOME](HOME.md) | Current Home and global navigation direction; contents, states, flows, E1 boundary and open questions |
| [EMBODIMENT](EMBODIMENT.md) | Focused source map and proposed frontend composition boundaries |
| [Rejected surface lab](specimens/surface-lab.html) · [historical render receipt](specimens/RENDER.md) | Retained experiment, not a visual or navigation baseline |
| [Retained research](../../../../research/player-experience/README.md) | Prior specimens and evidence, not mandatory geometry |
| [Product experience](../../../../docs/product/experience/README.md) | Current selected product meaning |
| [Client architecture](../../../../docs/technical/client/architecture.md) | Existing technical constraints |

## Current workshop checkpoint

Verified main `089bd56b66465a35e287d88eed5c9b4e79d73c51`; the prior workshop was persisted, but the owner rejected its incremental POC-like screen composition, top navigation and premature reader selection. The new direction is to reason creatively, one product space at a time, before choosing shared frontend furniture or component architecture. Home is a quiet game-like threshold with a single resume invitation, separate from My Stories; a slim expandable left navigation is a working candidate. See [HOME](HOME.md). The reader, My Stories, creation, Storytellers and other spaces are not yet designed. The previous lab remains historical evidence only. Existing safety and infrastructure findings remain useful; no final visual or architectural decision has been ratified.

## Remaining design work

Discuss My Stories, Creation, Storytellers, the story experience (Now, Journal and contextual knowledge), and personal/creative boundaries individually; each discussion starts from the user job and attention, then contents and transitions, then possible composition. Revisit shared navigation across the resulting environments. Only then compare representative compositions, settle navigation/URL and feature ownership, define the minimum visual system, census actual source and tests, determine exact compatibility paths and proposed component boundaries. Produce rendered interactive specimens (including narrow/long/empty/error cases), a concrete source migration and proof plan, and a defense of the selected bounded evolution. Review against current repository design/quality rules; obtain independent review and owner ratification before canonical promotion and construction planning. Scope selection is not a request for repeated routine approvals, nor a commission to build the unselected successor features.

No product canon, source, Change packet, live activation or provider call is authorized by this launch artifact. The [original deferred record](https://github.com/DenisSkulovic/offscreen-rpg/blob/0de76fc3ac46471cca3ef160228429b3450009e3/work/designs/backlog/player-experience-renewal/README.md) and [earlier creative dossier](https://github.com/DenisSkulovic/offscreen-rpg/tree/7694d4124e6227e7b6b5092ada4067a63df4b4fb/work/designs/open/player-experience-refoundation) preserve provenance. Do not restart historical dispatch.
