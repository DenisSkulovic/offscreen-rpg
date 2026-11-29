# Planner preflight | reconciled source evidence

**Candidate:** `69c611421810d9b0ef54b2032e0b225ab6f4bfe8` on `main`; owner report `/tmp/offscreen-next-e1-planner.eN55OB.txt` (1377-line command output; uploaded transcript SHA256 `abab8cd3e9691fe74d88beb79536527d583a64d0fb38661156104769331ad40e`; absolute local installed path not retained here). Remote main verified identical to the report at intake. The 86 persisted packet-group blobs were compared against the prior locally reconstructed exact packet tree (sorted path/blob inventory fingerprint matched). No runtime, build, package code execution, database or cluster operation. Accepted design remains `20e2d731ad6f34e885cb6983af3d047a672db576`; no architecture review reopening.

## P1 native lifecycle

Planning call shape resolved: installed Better Auth 1.7.5, Node v24.19.0. Native `asResponse:true` from `dist/types/api.d.mts:13–23`, `dist/api/dispatch.mjs:191–193,221–231,259–264`; refresh/no-refresh query in `routes/session.mjs:12–16,170–183`; sign-out optional body and success shape in `routes/sign-out.mjs:5–19,86–93`; native cookie arrays in `cookies/index.mjs:207–211` and `plugins/custom-session/index.mjs:51–54`. [Selected recipe](INTERFACES.md#b-lifecycle-adapter) now defines exact calls, status/body, multi-cookie forwarding and fresh original-cookie sign-out postcondition. The report is source excerpts, not proof that library mutations or errors behave as expected at runtime; 04 tests stubs, 20 G02 real native session rows and headers. No provider logout selected or forwarded. P1 construction closure does not certify native behavior.

## P2 affected source reconciliation

- **Alias closure:** report WEB CALLERS AND FIXTURES confirms all guarded paths in [SOURCE-MAP](SOURCE-MAP.md#exact-proposed-guarded-alias-map), including dynamic campaign literals `settings`, `actions`, `activity-controls`, `action-execution-controls`, `accepted-plan-controls`; no extra domain route. All actual story/Admin/terminal controller decorators re-read on report SHA. Chamber optional QA/lab controllers retain actual methods and registration; MSW old POST chamber mock must become actual PUT. Native public OAuth remains unversioned. The exact reported private pages are in 09; redirect-only stories/launch remains unchanged.
- **Identity composition:** `apps/api/src/app.ts` and `bootstrap/api-providers.ts` currently replace IdentityService with custom useValue; `tools/chamber/src/main.ts:618–635,674–684,725–727,1204` proves fixed legacy identity and actual native browser session. The selected [A contract](INTERFACES.md#a-api-protocol-and-actual-admission) keeps fixed legacy resolver but actual guarded native proof; 02/03/05 implement. `app-integration.ts:118–132` real synthetic auth fixture; `api-only-auth.ts`, boot03-distributed-app-integration.ts, story03-causal-multiprocess-harness.ts are legacy API-only paths, not new browser consumers. Legacy terminal tests and lab custom identity tests preserve unversioned behavior. No new custom identity bypass.
- **Early fixture ownership:** 08 T04 owns test-only fixture factory before 09–14 focused tests; 15 consumes rather than invents it. Existing reported test/mock paths are assigned below. Adapt marked responses and owner inputs only where required; keep old regression assertions, frozen canonical intent strings and public native OAuth. 15 full web test/typecheck and guards detect missed integration issues; no test is a proof of actual browser/native behavior.
- **Build and local launch:** `infra/images/release/release-service-origin.mjs` has only two old constants. Owner report identifies exact live imports in Dockerfile, verifier, verifier test, dockerfile-guard; copy list `lib-build.sh`, map `select-affected-images.mjs`. 16 retires module only after migrating them. `tools/chamber/src/main.ts:1154–1171` and `tools/api-integration/test/helpers/app-integration.ts:179–198` spawn native Next with old origin env, change both to explicit local-compat. API-only helpers retain legacy. `turbo.json` ordinary cached build remains fixed local via package scripts, release direct build does not consume cached web artifact. No hidden override via old env.
- **Dev/render fixtures:** exact tracked baseline JSONs `infra/workloads/tests/fixtures/{dev-1,dev-2,release}-baseline.json`; 17 changes only game-web profile/env/probe, 18 changes only release route object after 17 joins. Preserve current optional agent-worker graph and all source identity/forward checks. `infra/verification/dev-environments/recovery-programme.mjs` edits sign-in for recovery diagnostics, not a profile writer; preserve as is and verify existing checks. `dev-lifecycle.mjs` consumes assessWebDevServerReadiness, keep observation contract and owned lifecycle.
- **Route writer custody:** report shows install and smoke setup; `owned-app-resources.json` names indirect stack:down route removal. Actual `scripts/repo-tools/stack-lifecycle.mjs::buildStackPlan` constructs allowlisted deletes, `stack.mjs::runStackCliArgv/runPlannedCommand` executes. Actual `infra/clusters/kind/release/destroy.sh` is direct cluster reset; lock shared with install and smoke setup/cleanup before any observation or effect. `smoke.sh` read-only checks; preserve no write. Direct unmanaged kubectl/kind operations excluded by owner posture; native gate rechecks identity. Correct test path `infra/verification/smoke/gateway/tests/setup.test.mjs` (not nonexistent parent sibling), `infra/environments/release/test/rollout.test.mjs` and install-operation.test.mjs. No live command run.
- **Logging:** LOG CUSTODY section is empty (grep returned no hits in selected tracked paths). This is not proof of redaction in pinned gateway/API runtime. 01 strips SSE tag from canonical query; never log original URL/tag, G02/G06 prove actual API/gateway diagnostics do not contain synthetic canary tag; stop affected exposure if not demonstrated. No broad observability redesign.

## Exact observed fixture routing

The following are named writable tests only in their assigned cards or existing ownership. This inventory is from the report's WEB section, not a fabricated complete AST/import proof. A test that only checks pure DTO/return URL behavior is retained unchanged. Production source closure is verified by the 15 guard and actual joined source proof. No paid executor tasked with architecture discovery.

| Owner | Fixture paths (relative to apps/web/) | Disposition |
| --- | --- | --- |
| 13 | `src/features/admin/governance-panel.test.tsx` | Named fixture adaptation; preserve negative and domain assertions. |
| 13 | `src/features/admin/player-lookup.test.tsx` | Named fixture adaptation; preserve negative and domain assertions. |
| 13 | `src/features/admin/support-situation-panel.test.tsx` | Named fixture adaptation; preserve negative and domain assertions. |
| 13 | `src/features/admin/usage-lookup.test.tsx` | Named fixture adaptation; preserve negative and domain assertions. |
| 14 | `src/features/developer-tools/chamber/lab-workbench.test.tsx` | Named fixture adaptation; preserve negative and domain assertions. |
| 15 | `src/features/platform-entry/platform-entry-journey.test.tsx` | Named fixture adaptation; preserve negative and domain assertions. |
| 11 | `src/features/play/campaign-settings.test.tsx` | Named fixture adaptation; preserve negative and domain assertions. |
| 11 | `src/features/play/fork-historical-scene.test.tsx` | Named fixture adaptation; preserve negative and domain assertions. |
| 10 | `src/features/play/history.test.tsx` | Named fixture adaptation; preserve negative and domain assertions. |
| 11 | `src/features/play/play-command-intent.test.ts` | Named fixture adaptation; preserve negative and domain assertions. |
| 11 | `src/features/play/play-initial-recovery.test.tsx` | Named fixture adaptation; preserve negative and domain assertions. |
| 11 | `src/features/play/resolution-double-submit.test.tsx` | Named fixture adaptation; preserve negative and domain assertions. |
| 11 | `src/features/play/resolution-recovery.test.tsx` | Named fixture adaptation; preserve negative and domain assertions. |
| 11 | `src/features/play/ui/campaign-play.test.tsx` | Named fixture adaptation; preserve negative and domain assertions. |
| 10 | `src/features/play/use-story-live-updates.test.tsx` | Named fixture adaptation; preserve negative and domain assertions. |
| 11 | `src/features/play/view.test.tsx` | Named fixture adaptation; preserve negative and domain assertions. |
| unchanged | `src/features/recovery/read-error.test.ts` | Pure route/status taxonomy unless actual required source delta changes contract; no new owner. |
| 08 | `src/features/session/authenticated-query-provider.test.tsx` | Named fixture adaptation; preserve negative and domain assertions. |
| unchanged | `src/features/session/safe-entry-destination.test.ts` | Pure route/status taxonomy unless actual required source delta changes contract; no new owner. |
| 12 | `src/features/stories/drafts/draft-editor.test.tsx` | Named fixture adaptation; preserve negative and domain assertions. |
| 12 | `src/features/stories/launch/story-launch-form.test.tsx` | Named fixture adaptation; preserve negative and domain assertions. |
| 12 | `src/features/stories/launch/use-story-launch.test.tsx` | Named fixture adaptation; preserve negative and domain assertions. |
| 10 | `src/features/stories/library/draft-list.test.tsx` | Named fixture adaptation; preserve negative and domain assertions. |
| 10 | `src/features/stories/library/live-story-list.test.tsx` | Named fixture adaptation; preserve negative and domain assertions. |
| 12 | `src/features/stories/opening/opening-preview.test.tsx` | Named fixture adaptation; preserve negative and domain assertions. |
| 15 | `src/features/ux-evidence/ux-evidence.test.tsx` | Named fixture adaptation; preserve negative and domain assertions. |
| 07 | `src/server/nest-reader.test.ts` | Named fixture adaptation; preserve negative and domain assertions. |
| 09 | `src/server/seed-authorized-query.test.ts` | Named fixture adaptation; preserve negative and domain assertions. |
| 11 | `src/shared/api/resolution-intent-store.test.ts` | Named fixture adaptation; preserve negative and domain assertions. |
| 10 | `src/shared/api/story-snapshot-query.test.ts` | Named fixture adaptation; preserve negative and domain assertions. |
| 08 | `src/shared/api/story-snapshot-write.test.ts` | Named fixture adaptation; preserve negative and domain assertions. |
| 10 | `src/shared/api/story-update-stream.test.ts` | Named fixture adaptation; preserve negative and domain assertions. |
| 15 | `src/stories/history.stories.tsx` | Named fixture adaptation; preserve negative and domain assertions. |
| 15 | `src/stories/stories-library.stories.tsx` | Named fixture adaptation; preserve negative and domain assertions. |

**Standing:** P1 call shape and P2 reported census reconciled for packet submission. The report is a grep/excerpt census, not a complete compiler reachability or execution certificate. Independent readiness reviewer must inspect high-impact source, all task write/test routes and the new fixed-identity and lock choices. Any material remaining contradiction is scoped planner-blocked; unaffected Changes may be cleared independently. All 20 remain Proposed, pending independent review and explicit commission. G01–G07 NOT RUN. E4 canonical reconciliation and separate live authorization remain required where applicable.
