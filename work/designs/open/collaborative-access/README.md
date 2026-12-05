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
| Use in own story | ✓ | ✓ | ✓ |
| Make an independent copy | ✓ | ✓ | ✓ |
| Edit the original | ✓ | ✓ | |
| Manage sharing | ✓ | | |
| Manage ownership | ✓ | | |

For Stories, **gameplay participation is a separate capability**: reading or administering a story never authorizes acting for another player.

## Candidates to examine together with LIB, STO and Stories

- Several equal owners, with at least one owner always present.
- **History floors**: live public access, or a new grant, does not expose earlier private history automatically.
- Consistent revocation behavior and copy provenance.
- Retention of content already admitted into a story after a source is unshared (C2 direction), subject to explicit disclosure and reuse policy.
- **Open owner question:** whether an adopted Storyteller revision stays usable by its story after the profile is unshared. Continued use is favored but not ratified; it would be a proposed AUTHZ-D01 amendment.
