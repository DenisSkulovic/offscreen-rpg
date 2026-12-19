# Wave V | Central-ownership work reverted; valuable findings recovered

**What happened:** on 2026-12-05 a Claude Code session was given central ownership of the Wave V designs, to align them to the owner's vision and fill gaps. Over ten commits (`f1c68148d..76fcfedfc`) it converged the portfolio, but it reduced the product architecture and cut planned features:

- one notes file as the writer's knowledge;
- Document Collections and Workspace removed from the writer path;
- a mandatory single-call writer;
- features moved to "later".

Some of these cuts were accepted from independent review findings. **The owner rejected the work, and it was reverted in `d8b9b9939`; the tree is identical to `d80361bca`.** The session entries it added were removed by that revert. This entry replaces them.

**Rejection rationale (owner):**

- "Fill in the gaps" means add and connect, never descope.
- Technical review findings must not change approved requirements; a reviewer's simplicity argument is a question for the owner.
- A plumbing demonstration is not the playable product.

**Genuine owner decisions made in that session, still valid:** O1 live public access, never editable; O2 Try again retries the same choice; O3 per-document sharing later. **Still open:** continued use of an adopted Storyteller revision after unsharing (favored, not ratified; would amend AUTHZ-D01).

**Recovery (owner-directed):** [recovered findings](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--domain-capabilities/recovered-findings.md) records the valuable mechanisms as inputs for each designer, with an assignment matrix and the explicitly rejected material. Also added:

- three prepared investigations, each with designer assignment pending: [RET-D01 Retrieval](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--domain-capabilities/retrieval/PROPOSAL.md), [AUTHZ-D02 Collaborative Access](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--domain-capabilities/collaborative-access/PROPOSAL.md) and [PLIB-D01 Product Library](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--first-playable/product-library/PROPOSAL.md);
- Wave V backlog candidates with activation conditions;
- a "Recovered inputs" pointer in the LIB, WSP, STO, CAM, FND and DOM dossiers.

No existing requirement was changed. Historical sources: commit `76fcfedfc`.

**Evidence:** documentation only; links checked; no source or tests.
