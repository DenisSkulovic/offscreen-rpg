# NEXT-E1-20 | task queue

Base `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; check actual Change branch and predecessor receipts at dispatch. Proposed; selected task none. Planner-authored; independent readiness pending. Shared path custody: acceptance lead/owner; no live task dispatched without explicit permission. Dispatch serial T01 → T02 → T03. No concurrent child builds or tests in one checkout.

## T01 | Native guarded API/browser fixture | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, 01–19 joined; separate live/disposable permission applies only to later actual acceptance invocation.

May write: tools/api-integration/test/web-e1-qualification.integration.ts; scripts/repo-tools/focused-integration.mjs. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: existing app-integration.ts; private-route-evidence.integration.ts; admin-control-ssr.integration.ts; ../JOINT-PROOF.md API/browser gates.

Algorithm: Add named web-e1 provider-free suite using existing disposable fixture and explicit synthetic two-player, same-user relogin, staff reentry/epoch and old/new browser owners. Deterministic held request/digest/effect counter and actual marker/cookie tests. Add exact focus route; keep reset guard, no execution in construction. Use withAppIntegration and existing helpers.login for two users and same-user distinct native sessions; add exact suites['web-e1']='web-e1-qualification.integration.js' in focused-integration.mjs. The source construction/typecheck does not require DB permission; the actual focus run resets only offscreen_auth_test and remains separately owner-authorized. Include real local Chamber custom-identity compatibility specimen with native cookie and legacy fixed resolver (do not invoke paid Story launcher).

Test: Compile fixture only: pnpm --filter @offscreen/api-integration build (no fixture invocation)

Negative: Missing DB permission or wrong database path refuses; stale owner zero effects; old API no downgrade

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T02 | Artifact and owned edge proof fixture | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T01 source postcondition.

May write: infra/environments/release/web-e1-qualification.mjs; infra/environments/release/web-e1-qualification.test.mjs. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: 18/19 observation/transition contracts; ../JOINT-PROOF.md artifact/edge gates; existing native probe evidence.

Algorithm: Construct explicit operator invocation, inject read-only probes and planned selected warm/cold transition with exact ownership, native direct-vs-edge marker and adversarial fallback controls; bind artifact full digest/config/runtime, record clean rollback/refusal. Require explicit context and permission, no arbitrary target or automatic activation. Selected interface: node infra/environments/release/web-e1-qualification.mjs --context kind-offscreen-release --scenario observe|warm-restore|cold-refusal. Exact args, unknown or duplicate refused; `observe` takes no additional permission argument. Warm/cold require `--confirm-disposable kind-offscreen-release` in addition to separate recorded owner permission. Observe is read-only and checks pinned artifact, route, endpoint, profile and proof prerequisites, never deploys. Warm/cold modes require explicit separate operator authorization for exact context, captured owned generation or proven absence; no arbitrary target/cluster, no reset, no paid calls. Use existing 19 transition injection point for intentional post-switch validation failure and exact restoration; operator receipt records actual selected artifacts and scenario. Pure tests exercise parser/refusal and call trace. No live mode run during packet construction.

Test: node --test infra/environments/release/web-e1-qualification.test.mjs (pure injected fixtures only)

Negative: Wrong context, missing explicit authorization, unavailable restore or marker cannot switch web

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T03 | Verify joined source proof routes | Proposed task

DEPTH=PATCH · TEST. Requires: accepted packet, actual commission, T02 source postcondition.

May write: work/changes/open/nextjs-foundation/2026-11-29--next-e1-20-joint-qualification/PROOF.md. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: 01–19 actual receipts; ../JOINT-PROOF.md; actual fixture files.

Algorithm: Record exact joined SHA, tests executed and NOT RUN boundaries, check no unguarded direct private browser path and no missing task receipt. Do not execute heavy proof; owner ChatGPT acceptance later.

Test: git diff --check and exact assigned pure tests already in prior receipts

Negative: Any missing safety fixture or compile failure blocks affected acceptance

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.
