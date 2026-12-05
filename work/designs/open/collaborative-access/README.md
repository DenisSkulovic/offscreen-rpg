# AUTHZ-D02 | Collaborative Access

**Standing (2026-12-05):** prepared investigation, recorded by central coordination from the [recovered findings](../../committee/domain-wave-v/recovered-findings.md#22-shared-collaboration-semantics-collaborative-access-with-lib-sto-and-stories). Designer assignment pending owner. Not launched, frozen, defended, ratified or commissioned. It builds on the ratified [AUTHZ-D01](../../../../docs/technical/platform/security-and-trust-boundaries.md) and does not change it unless the owner ratifies an amendment.

## Target

One consistent, user-facing sharing vocabulary across shareable resources (Document Collections, Storyteller profiles and Stories), enforced by each resource owner. **No generic IAM framework or shared ACL package.**

## Settled owner decisions

- **O1:** public access is live, not a published snapshot, and never permits editing.
- **O3:** per-document sharing comes later; whole-resource sharing first.

## Starting vocabulary

| Capability | Owner | Editor | Reader |
| --- | --- | --- | --- |
| Read | ✓ | ✓ | ✓ |
| Acquire for reuse (resource-specific; not play or arbitrary export) | ✓ | ✓ | ✓ |
| Make an independent copy | ✓ | ✓ | ✓ |
| Edit the original | ✓ | ✓ | |
| Manage sharing | ✓ | | |
| Manage ownership | ✓ | | |

For Stories, **gameplay participation is a separate capability**: reading or administering a story never authorizes acting for another player.

## Candidates to examine together with LIB, STO and Stories

- Several equal owners, with at least one owner always present.
- **History policy (open):** public current-head read-only; LIB/STO central candidates prefer explicit full-retained-history disclosure to named collaborators with simple current membership rather than history floors or rotating grants. Compare and ratify before exposing historical content; an independent current-edition copy may share only current content.
- Consistent revocation behavior and copy provenance.
- Owner-directed frozen adoption: authorize the exact collection edition when attaching; persist consuming-story association; later ordinary source unsharing, edits, retirement or restore do not revoke its use. New acquisition requires current source rights; current story/task rights, private disclosure and actual security/legal policy remain. Future explicitly authorized playable forks remain independent after creation, but public reading is not blanket fork/export authority. Ordinary deletion is reversible retirement, not physical erasure.
- Copy-first Storytellers: copy another user's readable custom profile into independent private ownership before selecting; no external-original use grant. New selection needs current eligibility; already legitimately selected exact revision stays usable by its story despite ordinary archive/unshare/co-ownership/head changes, including new decisions and same-choice retry (STO/CAM central correction). No raw profile disclosure, arbitrary reuse or actual security/legal withdrawal override. Reconcile canonical AUTHZ-D01 deliberately before activation. See [DOM central review §11](../game-domain-decomposition/E1-REVISED.md#11-central-portfolio-review--ownership-without-unnecessary-coupling-2026-12-05). This charter remains unlaunched.
