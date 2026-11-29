# NEXT-E1-02 | task queue

Base `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; check actual Change branch and predecessor receipts at dispatch. Proposed; selected task none. Planner-authored; independent readiness pending. Shared path custody: web/API/infra as named. Dispatch serial T01 → T02 → T03. No concurrent child builds or tests in one checkout.

## T01 | Player proof and cookie-only branch | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, 01 source joined.

May write: apps/api/src/modules/auth/identity.ts; apps/api/src/modules/stories/story-player-identity.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: ../INTERFACES.md A player paragraph; identity.ts requireUser; story-player-identity.ts requireStoryPlayer; 01 outputs.

Algorithm: Resolve native getSession disableRefresh once per guarded ordinary request, compare tag using actual returned session/user before returning safe DTO. Expose API-internal proof for lifecycle; no raw session response. Retain unversioned resolver and bearer paths; v1 bearer denied before effect. Define/export LEGACY_IDENTITY symbol and optional constructor resolver; delegate legacy requireUser exactly, native proof independent. When context explicitly admits local fixed identity, resolve native user/session and compare actual user ID to fixed resolver ID before admitOwner; missing/mismatch refuses, never use fixed DTO as proof. Native observational getSession disables refresh and cookie cache.

Test: Source gate then T03

Negative: Same user relogin, different cookie after client preflight, malformed native session cannot admit stale tag

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

**Planner resolution 2026-11-29:** Option (b). In `identity.ts` define/export `WEB_V1_AUTHORITY` (Nest symbol) and `WebV1Authority = Readonly<{signingSecret:string; localFixedIdentity:boolean}>`; inject as optional application-scoped dependency into `IdentityService` beside optional `LEGACY_IDENTITY`; direct constructor compatibility and legacy behavior preserved. Absent/invalid signing authority refuses guarded admission with sanitized 503; no default secret. Guarded player admission resolves the actual native session (refresh and cookie cache disabled), enforces fixed-identity restriction when selected, derives the tag from the actual session/user and compares before effects; missing native session or fixed-user mismatch refuses; a fixed legacy DTO is never session proof. `StoryPlayerIdentity` uses existing request context to select guarded admission and delegates to `IdentityService`; it owns no configuration or signing. Joined `WebV1Context`/protocol primitives stay unchanged.

## T02 | Catalogue and stream guards | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T01 source postcondition.

May write: apps/api/src/modules/drafts/storytellers-controller.ts; apps/api/src/modules/stories/controllers/story-events.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: storytellers-controller.ts list; story-events.ts storyUpdates/stillAuthorized; ../INTERFACES.md A.

Algorithm: Authenticate catalogue only for v1; preserve legacy static response. Initial story stream guard before seam, periodic fresh actual proof from captured original headers and expected tag, compare original owner ID; no headers after response starts. Retain hub timers/limits/dedup/cleanup.

Test: Source gate then T03

Negative: Revoked/replaced session stops stream; absent v1 context keeps legacy behavior

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T03 | Test player resolver and stream boundary | Proposed task

DEPTH=PATCH · TEST. Requires: accepted packet, actual commission, T02 source postcondition.

May write: apps/api/test/web-v1-player-admission.test.mjs. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: T01/T02 files; ../INTERFACES.md A; existing apps/api/test/story-update-hub.test.mjs.

Algorithm: Inject native session result and context; assert ordinary one resolution, fresh periodic resolution, no domain callback/touch for wrong tag; safe DTO and legacy compatibility. Test optional legacy resolver still returns existing fixed DTO on unversioned calls; guarded real-cookie proof for local fixed identity requires matching user and distinct real session; no cookie, wrong native user, custom identity without explicit local mode all refuse.

Test: pnpm --filter @offscreen/api build && node --test apps/api/test/web-v1-player-admission.test.mjs apps/api/test/story-update-hub.test.mjs

Negative: Old tag + replacement session returns owner mismatch, zero effect; native refresh not invoked for bootstrap

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.
