# W6-08 | Player HTTP surface, session incarnation tag and player progress stream

**State: COMMISSIONED — task releases and proof boundaries in the [group](../EPIC.md) and [TASKS](SUBTASKS.md).** Implementation branch `implementation/wave-vi-first-playable`; Change branch `change/w6-08-http-surface`. Dispatch only under the group commission; no paid call, deployment or integration into main is authorized.

- **Kind:** implementation.
- **Authority:** owner ratification of the Wave VI designs and shared contracts at `7aa286d42` (2026-12-06), scope: design, canon promotion and construction planning.

**Outcome.** The player routes of [FSX §4](../../first-story-experience/E2-CANDIDATE.md#4-http-contract) exist on `/api` as thin Nest modules over package operations. They are guarded by the session incarnation tag ([FSX §6](../../first-story-experience/E2-CANDIDATE.md#6-session-incarnation-h3-g06-cf-8)) and stream player progress hints ([LWP §2–§7](../../live-writer-progress/E2-CANDIDATE.md#2-truth-and-the-three-streams)). All logic stays in packages; the app authorizes, parses, delegates and maps.

**Measurable postconditions** (what W6-09 consumes):

- `GET /api/me` returns `ownerTag`.
  - Every story route refuses a missing tag with 428 `web_owner_required`, a malformed or duplicate tag with 400, and an unequal tag with 409 `web_owner_changed`.
  - The tag check runs before any package call.
- The maximal valid launch body (≈168,962 bytes, [FSX §4.2](../../first-story-experience/E2-CANDIDATE.md#42-request-body-bound)) parses on the two named routes. Every other route keeps the 64 KiB parser. One unit over any schema bound returns 422, not 413.
- A launch PUT returns `202 {launchId, storyId, statusUrl}`; an identical replay returns the same receipt. A `commitUnknown` returns 503 with no refusal code.
- `GET /api/stories/:id/events` sends a first `ready` event (protocol, admitted tag, tier `player`, story scope), then safe phase changes and heartbeats. It never sends tool names, counts, text or cursors.

## Authority and baseline

- **Design:**
  - [FSX §3–§6](../../first-story-experience/E2-CANDIDATE.md#3-lifecycle-as-seen-by-the-browser) (routes, errors, body bound, session incarnation);
  - [LWP §2–§7, §12](../../live-writer-progress/E2-CANDIDATE.md#2-truth-and-the-three-streams), player stream only;
  - [shared contracts §1–§2](../../CONVERGENCE.md#1-lifecycle-launch-foundation-opening-continuation);
  - [PLIB §3](../../product-library/E2-CANDIDATE.md#3-api-seams-candidate-not-frozen): the `/publications` read only.
- **Canon:**
  - [HTTP API and client contracts](../../../../../../../docs/technical/platform/http-api-and-client-contracts.md);
  - [identities and access](../../../../../../../docs/technical/platform/identities-and-access.md#session-incarnation-tag);
  - [security and trust boundaries](../../../../../../../docs/technical/platform/security-and-trust-boundaries.md).
- **Rules:**
  - [architecture boundaries](../../../../../../../.agents/rules/architecture-boundaries.md#appsapi--a-conventional-nestjs-foundation);
  - [stack server](../../../../../../../.agents/rules/stack-server.md#nestjs-appsapi): authorize → parse → delegate → map; RFC 9457 Problem Details with a stable `code`; `StandardSchemaValidationPipe`.
- **Baseline:** latest main with joined Wave V and W6-01/02/03; accepted T01 is present on the target. T02 host, T03 DTO/list/publication source and T04 subscriber/stream mechanics are independent of the W6-06/07 join. Final projections and controllers consume actual prerequisite outputs below. Source facts are in [SOURCE-MAP](SOURCE-MAP.md).

## Predecessors (exact postconditions consumed)

| Predecessor   | Consumed                                                                                                                                                                                                                                                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WVW-04, W6-01 | `createStoryInTransaction`, `requireCurrentParticipant`, `CREATIVE_SETTINGS_LIMITS` and the preset table (options route)                                                                                                                                                                                                        |
| WVW-08        | `readPublication` (Journal detail)                                                                                                                                                                                                                                                                                              |
| W6-02         | Storyteller selectable profile list and the default resolver (profiles route)                                                                                                                                                                                                                                                   |
| W6-03         | `readStarterRelease(dir)` (templates and experiences routes; this Change wires the directory at boot)                                                                                                                                                                                                                           |
| W6-06         | T03/T04 final status/action/phase projection consumes actual status and eligibility; T05 command wiring consumes `@offscreen/story-play/commands`: `quoteLaunch`, `quoteCommand`, launch/decision/opening-start/retry (with `hints`), status reads and `commitUnknown`. No dependency for T02 or independent DTO/stream source. |
| W6-07         | T05 actual command start consumes `startAdmitted(receipt, {startAttempt, log})` and `startAttempt(client, db, attemptId)` from `./execution`; T04 final progress wiring consumes actual phase sources and `createActivities(deps)` accepting `hints`. No dependency for T02 or independent DTO/subscriber source.               |

## Scope

- **Owned files:**
  - `packages/platform/authn/src/{owner-tag.ts,session.ts,schemas.ts,config.ts}`;
  - `packages/domain/stories/src/stories/list.ts`;
  - `packages/domain/story-play/src/{reads,progress}/**` and its `./schemas` browser-safe export;
  - `packages/foundation/cache/src/subscriber.ts`;
  - `apps/api/src/{config/env.schema.ts,bootstrap/configure-http.ts,http/**,modules/{auth,stories,story-play}/**,app.module.ts}`;
  - their tests.
- **Exports:**
  - `@offscreen/authn`: `deriveOwnerTag`, `checkOwnerTag`;
  - `@offscreen/stories`: `listMemberStories`;
  - `@offscreen/story-play`: `./reads` (`readHome`, `listStorySummaries`, `readStoryView`, `listPublications`), `./progress` (`createHintPublisher`, `openPlayerStream`) and `./schemas` (browser-safe request and response schemas);
  - `@offscreen/cache`: `createSubscriber`.
- **No migration.**
- **Excluded:**
  - the developer routes, dev stream, preview publisher and designation (W6-10);
  - the collections catalogue and archive routes (W6-10b);
  - web screens (W6-09);
  - Redis ACL user provisioning in shared environments (held; until proven, only the player hint channel runs, because it carries no content);
  - UI-D01 G06 activation (held);
  - route rate limits beyond the LWP stream caps. Not a blocker for the development POC (the stream caps and Usage affordability bound paid work). **Required before external onboarding:** `@nestjs/throttler` with Redis storage keyed by actor, at least on the two 256 KiB launch routes and the mutation routes, with limits from validated configuration whose values need an owner decision.

## Collisions

- `apps/api/src/app.module.ts` and `config/env.schema.ts`: W6-10 and W6-10b each register one module and add config keys. Serialize their joins after this one.
- `packages/domain/story-play/package.json` exports and the lockfile belong to the custodian. This Change adds `@offscreen/cache` to story-play's dependencies and `@offscreen/story-play`, `@offscreen/stories`, `@offscreen/storyteller`, `@offscreen/content-packages` and `@temporalio/client` to `apps/api`.
- **Hints:** W6-06 composers and W6-07 `createActivities` already declare `hints?: {storyChanged(storyId)}` with a no-op default; this Change only passes the publisher from the composition root. No edit to their files.
- `packages/platform/authn/src/session.ts`: no other Wave VI writer.

## Route

- **Tasks:** [TASKS](SUBTASKS.md), T01–T07.
- **Proof:** [PROOF](VERIFICATION.md).
- **Size:** seven tasks at the upper band. The player routes, guard and stream share one HTTP contract and one integration suite. Splitting would duplicate the host infrastructure task.

## Design-level acceptance left open

- The provider-free browser journey ([FSX §10](../../first-story-experience/E2-CANDIDATE.md#10-proof-cases-all-not-run) last row) is W6-09 plus W6-11.
- Proxy buffering and timeouts against the real host (LWP §13) need authorization.
- Redis ACL isolation proof is held (LWP §14).
- The canon HTTP route register is reconciled at closure.

## Planned specification and implementation delta | planned-impact.v1

| Plane     | Disposition                                                                                                                                                                         | Evidence                 |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| Product   | unchanged: implements ratified FSX and LWP player behavior                                                                                                                          | owner ratification       |
| Technical | at closure, `http-api-and-client-contracts.md` and `identities-and-access.md` move the session incarnation tag and the story routes from "selected, not implemented" to implemented | canon at `9ec1a05f4`     |
| Code      | changed (files above). Negative: no SQL, transaction or business decision in `apps/api`; no credential or actor id from a query parameter; no player DTO field outside the FSX list | [PROOF](VERIFICATION.md) |
| Related   | group README register at closure                                                                                                                                                    | link health              |

## Reconciliation ledger (required before Done)

At closure:

- the group README register;
- the canon status lines above;
- the CONVERGENCE §9 row for the HTTP surface.
