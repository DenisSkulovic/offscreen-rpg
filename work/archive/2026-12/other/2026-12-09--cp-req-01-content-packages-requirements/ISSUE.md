# CP-REQ-01 | Content Packages requirements consolidation

**State:** Done (2026-12-09). ChatGPT independent review ACCEPT at candidate `57d4fe32e9987bf1ed377548ca1b2656995a8ec2` (inspected main `d873ce268`; no Critical or High findings; local tests and the reverse-consumer census not independently reproduced). Squash-joined to `main` at `ad86d5af8` ([archive ledger](../../README.md)).
**Kind:** documentation.
**Approval and owner:** owner-authorized requirements-first pass (AEH-D02/D03, 2026-12-09). The ChatGPT planner holds requirements, design, planning and independent review authority. The owner decided the traditional importers' retirement ([below](#owner-decision)).
**Integration:** `main`, from `19de59dea`, refreshed to `444f66b69` and `d873ce268`. Branch `change/content-packages-requirements-consolidation`.

## Outcome

A reader finds the Content Packages contract in one requirement set in the [package README](../../../../../packages/domain/content-packages/README.md#requirements), instead of reconstructing it from SCP-D01 and the archived W6-03 Change. The set covers only the starter release. The traditional world, rule and start importers are recorded as existing implementation pending retirement.

## Owner decision

**2026-12-09, owner: option B.** Retire the obsolete traditional world, rule and start v1 importer implementations (`src/world`, `src/rules`, `src/start` and their importer-only helpers and tests). The intended product capabilities stay: reusable worlds, optional rule packages, authored starting situations and invention ceilings, owned by their product pages. Their future implementation is designed against the renewed Library and gameplay architecture, not inherited legacy schemas.

Evidence considered: no production or tooling consumer reaches the importers, only their own tests do. The content-bootstrap image builds the package, but its entrypoint only reports that the importer is retired (HOR-D02). The schemas encode retired root hashes and document identities, and they have no world invention ceiling.

The removal is a separate compact Change, CP-RET-01, released after this candidate is accepted. Infrastructure retirement is not part of either Change.

## Authority

- **Product:** [entry and onboarding](../../../../../docs/product/experience/entry-and-onboarding.md), [Library and Workbench](../../../../../docs/product/storyteller/library-and-workbench.md), [profiles and settings](../../../../../docs/product/storyteller/profiles-and-settings.md), [rules](../../../../../docs/product/gameplay/rules.md).
- **Design:** [SCP-D01 E2](../../../../designs/open/starter-content/E2-CANDIDATE.md) §4–§6; [W6-03](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-07--w6-03-starter-content/ISSUE.md) and its proof and residual findings.
- **Adjacent requirement sets:** [Stories](../../../../../packages/domain/stories/REQUIREMENTS.md) for the invention vocabulary, locks and direction bound.
- **Source:** `packages/domain/content-packages` and its consumers at `19de59dea`, inspected for realization and gaps only.

## Planned impact | planned-impact.v1

| Plane     | Change                                                                                                                                                                                                       | Evidence          |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------- |
| Product   | `library-and-workbench.md`: the import and root-publication sentence no longer claims the runbook describes them; the intent is kept                                                                         | link check        |
| Technical | runbooks: `content-package-authoring.md` (importers pending retirement, document ID statement), `kubernetes-content-bootstrap.md` (Document Collections owns durable documents; Document Versioning retired) | link check        |
| Code      | unchanged: no source, test, content, schema, limit or dependency                                                                                                                                             | `git diff --stat` |
| Related   | package README requirement set; SCP-D01 standing lines corrected to the W6-02 and W6-03 realization; this packet                                                                                             | link check        |

## Settled directions applied

- Traditional importer behavior is out of the requirements, recorded separately as pending retirement.
- Stable release values and protection against consumer mutation are required; no mechanism is prescribed.
- A listed inventory entry whose item is absent refuses the release (not built).
- The append-only maintainer obligation, historical verification and runtime validation are distinct.
- `zod` is implementation, not a requirement.
- Bounded resource consumption is required. Shared contractual limits are separated from engineering policy.
- Invention domains, levels, presets, locks and the direction bound are Stories'.
- The trusted stable source-directory boundary and the path and byte guarantees are unchanged.

## Proof

Prettier and the remark link check on the changed files; `docs:orphans`; `pnpm check:structure` through the pre-push gate. Code: NOT RUN (no executable change).

## Handoff

Accepted and joined. Open: the planner's aggregate starter bound and the source of Stories' definitions for release validation (README "Needs clarification"); starter hardening for the README known gaps; CP-RET-01 (`change/cp-ret-01-retire-traditional-importers`), released for construction by the same review at plan `8fae9d455`.
