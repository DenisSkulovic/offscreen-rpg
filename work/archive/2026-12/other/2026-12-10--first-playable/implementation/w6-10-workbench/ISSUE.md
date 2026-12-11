# W6-10 | Developer story workbench, designation and dev progress stream

**State: COMMISSIONED. Nonfinal source checkpoints are on main: the dev stream and embedded workbench with DWB-E3-01 (`463fadfbf`), and T03a/T03b configuration and publication metadata at `69c6e1852` with residual corrections at `8e8f34df8` (2026-12-09). T03c selected-attempt expense source `a46ea3242` is [accepted for nonfinal local integration](../../../../../../sessions/entries/2026-12-09/story-workbench--expense-corrective-confirmation--8bce3bec21514a0cb5eda8da08db3c47.md), not yet joined. Open: W6-11 browser witness, exact body/revision/diff and preview views, remaining expense qualification, Redis ACL proof and full G02/G03.** Releases are in the [group register](../EPIC.md#construction-state-and-dispatch-2026-12-07) and [TASKS](SUBTASKS.md). [Group](../EPIC.md). Implementation branch `implementation/wave-vi-first-playable`; Change branch `change/w6-10-workbench`. Dispatch only under the group commission; nonfinal source checkpoints to main are authorized by it, deployment is not.

- **Kind:** implementation.
- **Authority:** owner ratification of the Wave VI designs and shared contracts at `7aa286d42` (2026-12-06), scope: design, canon promotion and construction planning.
- **Owner direction:** OD-W6-3 option A, a non-production-only designation.

**Outcome.** In a `development-poc` deployment, an allowlisted developer who opts into inspection at launch can open `/dev/stories/[storyId]` and read the attempt's files, exact revisions, server-side diffs, step timeline, context manifest, expense and coverage, plus a live dev stream with a provisional preview ([DWB](../../story-workbench/E2-CANDIDATE.md), [LWP](../../live-writer-progress/E2-CANDIDATE.md) dev rows). The workbench is read-only. Every sensitive read and every preview batch is audited before disclosure. In any other deployment the routes, channel and preview sink do not exist.

**Measurable postconditions:**

- With `OFFSCREEN_DEPLOYMENT` set to anything other than `development-poc` (or unset):
  - the API and the Worker refuse to boot when `DEV_INSPECTORS` is set;
  - the dev routes return 404;
  - no preview text reaches Redis.
- An ordinary owner without a designation gets the same 404 as a missing story on every dev route.
- An audit failure blocks the disclosure; the writer step is unaffected.
- The `holdPermitted` and `designate` providers replace W6-06's refusing defaults, so `opening_policy = hold` and a launch with `inspect` work only for an allowlisted developer in `development-poc`.
- `GET /api/dev/capabilities` answers `{inspect, hold}` in `development-poc` and is absent (404) elsewhere; `/me` and AuthN are unchanged.

## Authority and baseline

- **Design:**
  - [DWB §2–§6, §9–§10](../../story-workbench/E2-CANDIDATE.md#2-experience);
  - [LWP §2–§7](../../live-writer-progress/E2-CANDIDATE.md#2-truth-and-the-three-streams), the dev timeline and the ephemeral preview;
  - [shared contracts §4](../../CONVERGENCE.md#4-execution-evidence-and-retention).
- **Canon:** [security and trust boundaries](../../../../../../../docs/technical/platform/security-and-trust-boundaries.md#what-this-page-does-not-grant), the OD-W6-3 non-production inspection paragraph.
- **Baseline:** latest main. T01 follows the actual W6-10b deployment-schema source, not its complete Change; other portions consume exact outputs below. Final provider/route wiring and native proof require their joined predecessors. Source facts: [SOURCE-MAP](SOURCE-MAP.md).

## Predecessors (exact postconditions consumed)

| Predecessor | Consumed                                                                                                                                                                                                                                 |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WVW-07      | `story_play_working_revision`, `served_observations`, `story_play_tool_effect`, content decoder outcomes (`content`, `erased`, `corrupt`, `busy`), `requireCurrentParticipant(read)`                                                     |
| W6-05       | `createPreviewHandoff({publish})` with an injected publisher port                                                                                                                                                                        |
| W6-06       | T02 consumes actual `holdPermitted` and `designate(tx, actor, storyId)` composer dependencies with refusing defaults and `inspect` selection/digest (T04); T01 independent authority source need not wait. No W6-06 file is edited here. |
| W6-07       | T03 consumes committed step/effect records and exact served-observation identity; RH-04 holds affected evidence reads. T04 final Worker wiring consumes `createActivities(deps)` and actual host. T07 migration after joined W6-07.      |
| W6-08       | T02 consumes real story-play module; T04 stream source consumes subscriber/phase stream contract; T05 uses OwnerTagGuard, Problem Details and shared registration. No T01 wait.                                                          |
| W6-10b      | T01 consumes `offscreenDeploymentSchema` committed source from T03; T06 consumes `@offscreen/document-viewer` from T02. No whole-Change wait.                                                                                            |

## Scope

- **Owned:**
  - `packages/domain/story-play/src/inspection/**` (`./inspection` export);
  - `apps/api/src/modules/dev-stories/**`;
  - `packages/web/story-workbench/**` (`@offscreen/story-workbench-web`);
  - the existing E3 development-only route `apps/web/app/(authenticated)/dev/stories/[storyId]/page.dev.tsx` and its shared inspection components, only where the remaining evidence views require changes;
  - one migration.
- **Migration:**
  - `story_diagnostic_designation(story_id, user_id, granted_by, purpose, created_at, expires_at NULL, revoked_at NULL)`, with CHECKs `user_id = granted_by` and creator equality enforced at insert;
  - `story_diagnostic_access(actor, story_id, attempt_id NULL, object, action, purpose, outcome, at, correlation)`, with no body column ([DWB §4.1](../../story-workbench/E2-CANDIDATE.md#41-audit-granularity)).
- **Providers and amendments** (author against exact owner interfaces; serialize shared composition writes and integrate only after actual prerequisites join):
  - supplies the W6-06 `holdPermitted` and `designate` providers from the API composition root; no W6-06 file changes;
  - the W6-07 Worker composition: installs the preview publisher only under `development-poc`;
  - `GET /api/dev/capabilities` in `DevStoriesModule`; `/me` and `@offscreen/authn` are untouched.
- **Excluded:**
  - any control or mutation in the workbench;
  - option B or C designations;
  - a production investigator capability;
  - retention limits (no number before measurement, DWB §6);
  - Redis ACL provisioning in shared environments (held). Without proven ACL isolation, the preview reports itself unavailable (LWP §3).

## Collisions

- **Migration stream:** serial after W6-07.
- **Shared files:**
  - `apps/api/src/app.module.ts` and `env.schema.ts` (W6-08, W6-10b);
  - `apps/worker/src/**` (W6-07);
  - `apps/web/next.config.ts` (W6-09, W6-10b);
  - the lockfile: this Change adds the maintained `diff` package to story-play (custodian).

## Route

- **Tasks:** [TASKS](SUBTASKS.md), T01–T07.
- **Proof:** [PROOF](VERIFICATION.md).

**Split from the library.** The workbench and the library were planned as one W6-10. They are two Changes:

- W6-10: the workbench.
- [W6-10b](../w6-10b-library/ISSUE.md): the library.

The reasons:

- They share only the pure viewer.
- They have different authorities: designation versus `can_read` membership.
- They have different deployment gates: `DEV_INSPECTORS` versus `OFFSCREEN_STORY_ARCHIVE`.
- Together they would need about twelve tasks.

`W6-11` is not used for the library because the W6-04, W6-06 and W6-07 packets already reserve W6-11 for joint qualification.

## Design-level acceptance left open

- W6-11 owns DWB §10 browser proof; the E3 metadata portion passed (13 workbench, 15 ordinary; held and blocked cases excluded). The remaining full-content and preview cases and joint aggregate proof are still owed.
- Measured physical bytes by content class before any retention limit (DWB §6).
- Redis ACL isolation proof (LWP §14).
- Production body capture before external onboarding waits on the player-data-lifecycle gate (security canon).

## Planned specification and implementation delta | planned-impact.v1

| Plane     | Disposition                                                                                                                                                                      | Evidence                 |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| Product   | unchanged: implements ratified DWB and OD-W6-3                                                                                                                                   | owner ratification       |
| Technical | at closure, the security canon's OD-W6-3 paragraph notes that the designation and audit exist                                                                                    | canon at `9ec1a05f4`     |
| Code      | changed (files above). Negative: no dev route, channel or sink outside `development-poc`; no ownership-implied access; no raw reasoning; no arbitrary hash or storage-key lookup | [PROOF](VERIFICATION.md) |
| Related   | group README register                                                                                                                                                            | link health              |

## Reconciliation ledger (required before Done)

At closure:

- the group README register;
- the CONVERGENCE §9 row for the workbench;
- the DWB §11 counterpart rows (AUTHZ designation and audit placement, PLIB viewer contract) marked consumed;
- the W6-05 packet's preview-publisher ownership line (already pointing at this Change) rechecked.
