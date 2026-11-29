# NEXT-E1-13 | task queue

Base `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; check actual Change branch and predecessor receipts at dispatch. Proposed; selected task none. Planner-authored; independent readiness pending. Shared path custody: web/API/infra as named. Dispatch serial T01 → T02 → T03 → T04. No concurrent child builds or tests in one checkout.

## T01 | Player lifecycle UI | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, 04/05/08/09.

May write: apps/web/src/features/session/session-refresh.tsx; apps/web/src/features/session/sign-out-button.tsx. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: SessionRefresh authClient.useSession and /api/me; SignOutButton signOut; ../INTERFACES.md B/E.

Algorithm: Remove protected native-client useSession/signOut paths; use guarded observational check/refresh and explicit one-shot signout permit. Revalidate after possible native cookie effects, no false logout on 503, hard safe entry on authoritative transition, base change retires both. Native OAuth sign-in unchanged.

Test: Source gate T04

Negative: Late Set-Cookie or unknown response cannot enable another owner; no automatic signout retry

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T02 | Staff transport and transition | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T01 source postcondition.

May write: apps/web/src/lib/admin-transport.ts; apps/web/src/features/admin/enter-admin-session.tsx; apps/web/src/features/admin/exit-admin-session.tsx. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: admin-transport.ts all current functions; enter/exit buttons; ../INTERFACES.md E; ../SOURCE-MAP.md staff routes.

Algorithm: Pass explicit capture for every existing transport function; enter player permit validates staff-tag success without adoption, hard navigate/rebootstrap. Exit staff permit, only authoritative success settles, no unconditional finally navigation or clear. Preserve DTO validation, resource equality and safe routes.

Test: Source gate T04

Negative: Owner mismatch no false exit, no staff activation from response alone

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T03 | Staff panels and terminal approval | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T02 source postcondition.

May write: apps/web/src/features/admin/case-queue.tsx; apps/web/src/features/admin/governance-panel.tsx; apps/web/src/features/admin/player-lookup.tsx; apps/web/src/features/admin/support-situation-panel.tsx; apps/web/src/features/admin/usage-lookup.tsx; apps/web/src/features/terminal/terminal-connect-form.tsx. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: ../SOURCE-MAP.md staff/session/terminal row; admin-transport.ts; terminal-connect-form.tsx; ../INTERFACES.md F.

Algorithm: Capture before every actual read/mutation callback, pass through transport and fence result/state/navigation; pairing consent remains server-bound, approve guarded POST and no auto retry; preserve role and resource checks and no extra entitlement.

Test: Source gate T04

Negative: Stale admin or terminal callback no new-owner effect, staff route never uses player tag

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T04 | Test guarded transitions and staff/terminal fixtures | Proposed task

DEPTH=PATCH · TEST. Requires: accepted packet, actual commission, T03 source postcondition.

May write: apps/web/src/features/session/web-session-lifecycle.test.tsx; apps/web/src/features/admin/web-staff-admission.test.tsx; apps/web/src/features/terminal/terminal-connect-form.test.tsx; apps/web/src/features/admin/governance-panel.test.tsx; apps/web/src/features/admin/player-lookup.test.tsx; apps/web/src/features/admin/support-situation-panel.test.tsx; apps/web/src/features/admin/usage-lookup.test.tsx. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: T01–T03; ../INTERFACES.md E/F.

Algorithm: Fake marker/tag responses and deferred effect, player→staff no adoption, uncertain logout unavailable, stale terminal approval, staff-only exit and cross-tab base retirement. No native/provider call. For these named existing suites, adapt explicit owner input or mount owner fixture from 08 T04, use v1 request assertions/marked responses, preserve all original business/negative assertions and canonical frozen endpoint strings. Check actual outgoing expected tag before matching response; never blanket-wrap fetch to manufacture successful markers. Source-only command-intent tests keep canonical endpoint identity and are edited only if types require it.

Test: pnpm --filter @offscreen/web exec vitest run src/features/session/web-session-lifecycle.test.tsx src/features/admin/web-staff-admission.test.tsx src/features/terminal/terminal-connect-form.test.tsx (focused when all imported predecessors landed; otherwise 15 joined proof)

Negative: No unversioned fallback or false success from native cookie-changing uncertainty

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.
