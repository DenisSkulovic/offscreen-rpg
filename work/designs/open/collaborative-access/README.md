# AUTHZ-D02 | Collaborative resource access

**Standing (2026-12-05):** launched (prepared) by the Wave V central owner in the [central convergence](../../committee/domain-wave-v/portfolio-convergence.md#c1--one-collaboration-vocabulary-for-every-shareable-resource) at `main` `d80361bca616a88450a8b5344b42cb0a55120f38`. It is a bounded evolution of the archived, owner-ratified [AUTHZ-D01](../../archive/authz/README.md), not a new IAM framework or package. The starting position below combines owner decisions O1 and O3 with central decision C1. Not yet defended or ratified. Until this design evolves the canonical [security contract](../../../../docs/technical/platform/security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1), production access stays **owner-only**.

## Why this exists

Three resources are now shareable: document collections, Storyteller profiles and stories. Their designers had begun defining their own roles, history visibility, publication and revocation. Without one vocabulary, "reader", "editor", "public" and "revoked" would mean three different things. This design fixes the **semantics once**. Each owning package still enforces them in its own tables.

## Starting position

**Content resources** (collection, profile):

| Role | Read | Use / copy | Edit content | Manage sharing |
| --- | --- | --- | --- | --- |
| Owner (≥1, equal) | Full history | Yes | Yes | Grants, owners, public toggle |
| Editor | From floor | Yes | Yes | No |
| Reader | From floor | Yes | No | No |
| Public (O1, live) | Latest + history from public floor | Yes (signed-in use/copy) | Never | No |
| No access | Concealed absence | No | No | No |

- **Floor:** the version current when that access began. Owners have no floor.
- **Use** means attaching a collection to a story the actor may configure, or applying a profile. **Copy** creates an independent resource owned by the copier, with no inherited grants and no live link. There is no separate permission for either: anyone who can read can use and copy.
- **Live public (O1):** the latest saved state is public, including future edits, until the owner turns it off. Turning it back on sets a new floor. Pins stay exact; a pin never re-grants access after public is turned off.
- **Granularity (O3):** whole-resource grants only. Per-document grants inside a collection are a later evolution.
- **Revocation:** terminal. A re-grant gets a new identity and floor. Every protected use, delayed disclosure or effect rechecks current access: there is no fallback to another lane or to the latest version.
- **Last owner:** every membership writer serializes on the resource root, and the last owner cannot be removed or demoted.
- **Targets:** stable AuthN user IDs from an authorized invitation or discovery flow. No email enumeration and no group or domain grants.

**Story resource:** owner (administers), player (acts when addressed), reader (later, together with public story reading). Administration never implies acting for another player. E1 creates one member who is both owner and player.

**Story-owned content (C2):** published passages and the managed story collection, including the writer's notes, stay readable to story members after any independent source is revoked. Independent sources need current access on every use. Story history keeps the captured profile name as attribution. **Proposed amendment to AUTHZ-D01 (C11, review 01 M7):** an adopted profile revision stays usable by its story after revocation. This is profiles only and needs owner ratification; in E1 it applies only to public built-ins.

## Investigate

1. Check this position against AUTHZ-D01's ratified rules (default-deny, per-action scoped checks, concealed absence, delayed-disclosure cutoff, AUTHZ-M01/M02) and name each clause it supersedes.
2. Settle the open edges: how a public reader appears to the system (anonymous vs signed-in for use/copy); invitation flow ownership; account closure and last-owner recovery; moderation and content-rights gates before public activation; caching and CDN rules for public reads.
3. Decide whether the three owners share a small pure helper (role → allowed actions, floor check) or simply follow the same written rules. Prefer the written rules until duplication is real.
4. Produce negative proof cases that every resource owner must pass: guessed IDs, editor self-escalation, a concurrent last-owner race, pre-floor history masking, public-off while a pin exists, revoke between read and disclose, and leaks through list, count or search.

## Exit

A bounded E1 that evolves the canonical security contract text, includes the proof matrix each owner adopts, and gets an independent review and owner ratification. Counterparts: [LIB-D01](../library/README.md), [STO-D01](../storyteller/README.md), [CAM-D01](../campaign/README.md), [RET-D01](../retrieval/README.md) (search filtering), [FND-D01](../foundation-integration/README.md) (delayed-disclosure cutoff in paid paths).
