# Wave V | Owner-directed technology consolidation (central custody)

Owner commission (2026-12-05): a sequential central revision of the affected Wave V designs onto the authorized direction:

- the native AI SDK;
- Mastra Workspace, file tools and skills, without Mastra Agent, Memory, Workflows or Server;
- PostgreSQL + Drizzle bodies;
- native Temporal with per-step execution;
- explicit child invocation.

An owner correction mid-course required:

- no Campaign umbrella package;
- working-file custody kept distinct from collection persistence and from Story Play composition, placed by cohesion;
- the Agents turn, context and manifest mechanisms kept as explicit simplification candidates;
- accepted guarantees distinguished from predecessor mechanisms;
- explicit size bounds.

**Result:** one `E2-CONSOLIDATED.md` candidate per design (FND, LIB, WSP+DW, RET, Delegation, STO, AUTHZ, CAM, DOM), plus a walkthrough alignment and the central map and decision register in [TECHNOLOGY-CONSOLIDATION](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--domain-capabilities/TECHNOLOGY-CONSOLIDATION.md). Each design README points to its candidate; E1 files remain history.

**New upstream facts inspected at `@mastra/core@1.82.0`:**

- `apply_patch` performs a move as write plus delete, never `moveFile`. The candidate therefore uses a server-owned `move_file` and disables `apply_patch`.
- The grep tool delegates to the provider's `grep()`.
- `VersionedSkillSource` and `collectSkillForPublish` exist.

**Standing:** baseline `main` `5917cddfd`; documents only, published to `main` on owner instruction as unratified proposals. No production code, migration, dependency or paid call. All `*-E2-Q*` qualification is NOT RUN. Next: independent review and owner ratification of the register.
