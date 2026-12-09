# STORIES-REQ-01 | Stories requirements consolidation

**State:** Done (2026-12-09). Review 01 REVISE at `863316323`; focused correction at `4768086ea`; Review 02 ACCEPT WITH MINOR CORRECTIONS, with L01 applied; squash-joined to `main` at `35fb1aaf6` ([archive ledger](../../README.md)).
**Kind:** documentation.
**Approval and owner:** owner-authorized requirements-first pass (AEH-D02/D03, 2026-12-09). The dedicated ChatGPT planner holds requirements, design, planning and independent review authority. This Change promotes accepted intent and records unresolved matters; it ratifies no new guarantee, policy, retention, deletion right or mechanism.
**Integration:** `main`, from `19de59dea`. Branch `change/stories-requirements-consolidation`.

## Outcome

A reader finds the Stories guarantees in one package requirement set instead of reconstructing them from WVW-04, W6-01, CONVERGENCE, CAM-D01 and AUTHZ. The requirements are stated independently of the current mechanisms, which the README describes. The confirmed gap is recorded: Stories keeps the private Story Prompt outside the reach of Story Play's erasure.

Meaning that must stay intact:

- atomic creation composed into Story Play's launch;
- immutable revisions with exact-revision saves;
- frozen adoption and carry-forward without upstream recheck;
- trusted origin, ceiling and locks;
- indistinguishable refusal, authority before replay, last-administrator protection;
- the AUTHZ split: Stories owns membership, Story Play owns execution fencing;
- the selected lock-order policy;
- the intended archive, finish, deletion, configuration-editing and participation capabilities.

## Authority

- **Product:** [entry and onboarding](../../../../../docs/product/experience/entry-and-onboarding.md#launch-and-first-arrival), [profiles and settings](../../../../../docs/product/storyteller/profiles-and-settings.md#changes-during-play), [navigation and stories](../../../../../docs/product/experience/navigation-and-stories.md).
- **Technical:** [selected resource authorization](../../../../../docs/technical/platform/security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1) and [what this page does not grant](../../../../../docs/technical/platform/security-and-trust-boundaries.md#what-this-page-does-not-grant) (player-data-lifecycle gate).
- **Design:** WVW-04 and W6-01 (archived Changes), [CONVERGENCE](../../../../designs/committee/first-playable/CONVERGENCE.md) §2, §4 and §5, and the CAM-D01 [Stories direction](../../../../designs/open/campaign/STORIES-DIRECTION.md).
- **Source:** `packages/domain/stories` and its consumers at `19de59dea`, inspected for realization and gaps only.

## Planned impact | planned-impact.v1

| Plane     | Selected authority and exact change/no-op                                                                                                                                                                                                                                                 | Related documents/maps to inspect                                       | Evidence/decision                   |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------- |
| Product   | unchanged. A stale realization bullet in `profiles-and-settings.md#current-implementation-boundary` is transferred to STO-REQ-01, which owns concurrent edits to that page (see Handoff).                                                                                                 | `docs/product/storyteller/profiles-and-settings.md`                     | review H02 canonical reconciliation |
| Technical | changed: `security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1` gains one sentence on the membership versus execution-fence split; `#what-this-page-does-not-grant` gains one sentence on the Stories erasure gap. Both link the package set; nothing is copied. | `docs/technical/platform/persistence-and-caching.md` (no Stories claim) | review H02, H03                     |
| Code      | unchanged: no source, test, schema, migration or dependency in the diff                                                                                                                                                                                                                   | package README source map                                               | `git diff --stat`                   |
| Related   | changed: `packages/domain/stories/REQUIREMENTS.md` (new), `packages/domain/stories/README.md` (realization and known gaps), CONVERGENCE §4.3 (corrected the stale whole-story deletion claim), this packet and [REVIEW](REVIEW.md)                                                        | STORIES-DIRECTION, WVW-04 and W6-01 remain design history               | link check                          |

## Claim map

| Before                                                      | After                                                                                          |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Stories guarantees spread across design records             | One package requirement set; mechanisms in the README                                          |
| CONVERGENCE §4.3: "whole-story deletion is one statement"   | Not provided by the current implementation; authority and mechanism unresolved behind the gate |
| AUTHZ revocation bullet named no Stories/Story Play split   | Stories owns membership and ordering; Story Play owns the execution fence and its proof        |
| Player-data-lifecycle paragraph silent about Stories copies | Names them, and requires any authorized erasure to reach them                                  |

**Falsifying counterexample:** the Change has failed if a reader concludes any of the following from the new text:

- that receipts are retained permanently, or that deletion is a selected right;
- that Stories must reuse Story Play's content store;
- that a member-row change alone proves the revocation of running execution;
- that Collections withdrawal is installed.

## Proof

- Prettier and the remark link check on the changed files; `pnpm check:structure` through the pre-push gate. Semantic before/after review against the review findings.
- Code: NOT RUN (no executable change).

## Handoff

- Accepted and joined; see the [review record](REVIEW.md).
- **Transferred to STO-REQ-01, the owner of `profiles-and-settings.md` edits (open).** STO-REQ-01 landed on `main` at `03ff41a37` without this edit, so the bullet is still stale at that page's owner. Stories does not edit the page. In `#current-implementation-boundary`, replace the bullet "The editor does not yet expose **narrative initiative**, a campaign **narrative-direction** revision, or **canon-invention** permissions per domain." with the following text (its link is relative to the product page):

  ```markdown
  - Story creation stores and validates per-domain **canon-invention** permissions, the ceiling and prepared locks, and Customize offers the three presets. No editor exposes **narrative initiative**, a campaign **narrative-direction** revision, per-domain invention overrides, or any settings change during play ([Stories requirements](../../../packages/domain/stories/REQUIREMENTS.md#required-behavior)).
  ```

  Also revisit the following paragraph's claim that tasks receive no captured per-domain answer: admission now captures one.
