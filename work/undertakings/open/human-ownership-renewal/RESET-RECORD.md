# HOR-ROOT-01 | historical corpus reset record

**Pre-demolition Git SHA (full recovery):** `8e337b2eeac313f990cd15f4e53374b700c7523d` on `main` (owner-inspected baseline `0e068a1ab5caaf8fa6be070acf2eed2c8298db6a` is an ancestor). Retrieve any removed tree with `git show <sha>:<path>` or the branch/tag at that revision.

**Published candidate:** branch `change/hor-root-01-demolition` (this Change).

## Owner direction enacted

- Demolish rejected implementations and obsolete historical planning material in `work/`, `research/` and `evidence/`.
- Retain sound technical foundations under `docs/`, `apps/`, `packages/`, `infra/`, `tools/`, `content/` and agent harness paths.
- Recover a small, understandable active work tree centered on [Human Ownership Renewal](UNDERTAKING.md).
- Design domain packages and applications only after human comprehension, not construction volume.
- **Not** acceptance of deleted domain source, **not** a lift of the development freeze, **not** qualification of the post-demolition system.

## Retired programme and Design groups

| Group | Disposition |
| --- | --- |
| Undertaking `first-playable-campaign` | **Cancelled / superseded** by domain reset |
| Undertaking `player-experience` | **Cancelled / superseded** |
| Designs `api-operation-admission-delivery`, `campaign-scene-authority`, `durable-story-execution`, `inference-foundation`, `library-and-workbench`, `playable-campaign-integration`, `repository-agent-workbench` | **Retired** (open trees deleted; recover from pre-demolition SHA) |
| Open Change groups for the above gameplay/inference programmes | **Retired** |
| `work/changes/backlog/`, `work/designs/backlog/`, `work/undertakings/backlog/` | **Cleared** |
| `work/changes/archive/`, `work/designs/archive/`, `work/undertakings/archive/`, `work/tasks/archive/` | **Historical bodies removed**; minimal README markers retained where present |
| `research/` (entire root) | **Removed** from active tree |
| `evidence/` (entire root) | **Removed** from active tree |
| Synthetic agent-worker qualification Task `wr-e1-native-qualification-matrix` | **Retired**; obligation summarized below |

## Preserved low-resolution visions

| Vision | Active path |
| --- | --- |
| Library and Workbench | [LIBRARY-AND-WORKBENCH-VISION.md](../../../designs/open/library-and-workbench/VISION.md) |
| Storyteller | [STORYTELLER-VISION.md](../../../designs/open/storyteller/VISION.md) |
| Campaign | [CAMPAIGN-VISION.md](../../../designs/open/campaign/VISION.md) |
| Package convention draft | [PACKAGE-ARCHITECTURE.md](PACKAGE-ARCHITECTURE.md) |

## Active work retained

- [Human Ownership Renewal](UNDERTAKING.md) (five core documents + this record).
- Designs: HOR-D01 Human Readability Foundation (deleted; recover at `a202807a1:work/designs/open/…`), HOR-D02 Legacy Source Retirement (deleted; recover at `a202807a1:work/designs/open/…`).
- Changes: [HOR-DOM-RESET-01](../../../changes/archive/2026-12/other/2026-12-03--hor-dom-reset-01-demolition/CHANGE.md) (domain source demolition; landed 0e068a1ab), [HOR-ROOT-01](../../../changes/archive/2026-12/other/2026-12-03--hor-root-01-demolition/CHANGE.md) (this packet; landed 5b1e19735).
- Concurrent demolition branches exist for API and worker scope on separate worktrees; not modified by this packet.
- Operational tasks under `work/tasks/open/` (resource profiles, Grafana review, local resource baseline) — infra obligations only.

## Frozen-source consolidation (2026-12-02) — essential facts

Immutable session: [hor--demolition-checkpoint-integration](../../../sessions/entries/2026-12-02/hor--demolition-checkpoint-integration--1357ccc4ca248e7789f9d1264675fdfa.md).

- Bulk source demolition experiment merged to main as `52dce7eb53d3ca8c8d5a51ba8292fb83a53f1c94` (749 deletions; intentionally non-buildable checkpoint).
- Recovery tags: `recovery/frozen-2026-12-02/hor-d02-pre-demolition-main`, `recovery/frozen-2026-12-02/hor-d02-demolition-candidate`.
- Broader frozen-source consolidation session (if needed): `git show 8e337b2:work/sessions/entries/2026-12-02/repo--frozen-source-consolidation--7c1e5a90b2d44f6e8a3b19d0c4e57f21.md`.

## Outstanding safety and operational obligations

Consolidated from retired evidence and tasks; **historical qualification ≠ post-demolition proof**.

| Area | Essential conclusion | Recovery reference (pre-demolition SHA) |
| --- | --- | --- |
| PostgreSQL / migrations | Database Foundation E1 bounded acceptance; G2 credential/occupied maintenance and wider VER04/DBOPS gates **not** closed | `work/designs/archive/database-foundation/`; `docs/technical/platform/database-infrastructure.md` |
| Document versioning | Owner-accepted E1 qualification recorded | `evidence/runs/2026-11-30-document-versioning-e1.md` |
| Temporal / durable execution | Native joint qualification PASS at bounded E1 scope; production hardening not proven | `evidence/runs/2026-11-29-durable-execution-e1.md` |
| Developer environment | DER E1 source accepted; native qualification partially FAIL/NOT RUN | `evidence/runs/2026-11-30-der-e1-native-qualification.md` |
| Worker runtime | Source foundation accepted; full native matrix **deferred / not demonstrated** | `evidence/runs/2026-11-29-worker-runtime-e1.md`; archived `work/tasks/open/2026-11-29--wr-e1-native-qualification-matrix/` |
| Observability | OBS E2 bounded acceptance; live operational proof separately gated | `docs/technical/platform/observability-native-infrastructure.md` |
| Security / privacy / financial | Prior programmes enforced fail-closed and spend boundaries; re-validate on any new activation | `docs/technical/platform/verification-programmes.md` |
| Resource profiles (open tasks) | Postgres/Temporal/Observability capacity baselines proposed, not executed | `work/tasks/open/2026-11-29--*` |

DOC01 retained observation tree last indexed at Git `cda7444e7bb8910e228164cb97a17b504f7c2415` as `evidence/inspections/doc01-retained-observations/` (full tree at pre-demolition SHA only).

## Creative specimens (HTML, not in active tree)

Recover for future frontend work:

- `research/player-experience/specimens/composition-lab/index.html`
- `research/player-experience/specimens/design-lab.html`
- `research/player-experience/specimens/book-interaction-lab/index.html`
- `research/player-experience/specimens/adaptive-leaf-lab/index.html`

## Retired work vs demonstrated results

Deleted planning packets and archives are **rejected or superseded coordination**, not proof that prior foundations never existed. Accepted bounded foundations (database, document versioning, durable execution source, observability source, etc.) remain documented under `docs/` and recoverable from Git; their historical evidence files are not copied into this record.

## Integration blockers after this Change

1. Reconcile `scripts/check_docs.py`, `scripts/repo-tools/*` and CI validators that still reference deleted `work/` archive paths, `research/` or `evidence/` (census in HOR-ROOT-01 receipt; protected dirs not bulk-edited).
2. Merge order with `change/hor-dom-reset-01-demolition` and any remaining application demolition candidates.
3. Repair inbound links in `docs/` and agent instructions in a follow-up tooling pass.
4. Development freeze and `Current work: none` remain until explicitly changed by the owner.