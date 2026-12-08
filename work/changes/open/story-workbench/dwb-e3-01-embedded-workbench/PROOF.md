# DWB-E3-01 | Assigned proof

**Standing (2026-12-09):** P01–P03 run on the Change branch after merging main `55a3a3fe9`; N01 partly run; N02 and N03 NOT RUN. Parent runs checks once on the integrated candidate. Disposable provider-free resources, synthetic sessions and stories, no owner's DB, real grant, supplier call or release deployment. Record commands, revision, counts/results, output identities and cleanup, not just PASS labels.

## Construction receipt

| Check | Result |
| --- | --- |
| Build and typecheck of API and its dependencies, stories-web, story-workbench-web, design-system; clean `next typegen && tsc --noEmit` | PASS |
| Tests: design-system 58, stories-web 42, story-workbench-web 13, web 99, API 84 | PASS |
| Launcher and config tests 108; `bash -n scripts/dev-actions.sh` | PASS |
| Release `next build` with `OFFSCREEN_DEV_WORKBENCH=1`: no `/dev` route; no inspector strings in server, static or standalone output | PASS |
| API release compile: no dev-stories, dev-main or local-inspection files | PASS |
| `pnpm lint:deps` | 0 errors; 2 new warnings (below) |
| ESLint and Prettier on changed files | PASS outside `infra/development`; its 27 lint errors and the format warnings are identical on main |
| Trial merge with W6-10 `5c6d6022d` and W6-11 `8467ff4c0`: story-play 366, harness 7, API 84 of 85 | one expected seam (below); `dev-stories` 12/12 with it fixed |
| N01 real `next dev` in a browser, built output of an unflagged build; N02 image; N03 browser profiles | NOT RUN |

Footprint against `55a3a3fe9`: code and config +1004/-231, tests +855/-31, docs +28/-7, excluding W6-10 and W6-11. The estimate was +250–500/-50–150 product/config and +220–450 tests, so both are about double.

**Join seam:** whichever of this Change and `change/w6-10-workbench` lands second must make the test `a heartbeat is a typed frame that repeats the last timeline id` use `withLocalApp` instead of `withApp`.

**Open, Medium/Low:**
- N03 may fail on the egress guard: by source reading, Next 16.3.5 `next dev` looks up `registry.npmjs.org` when a browser connects. Owner W6-11; the guard is unchanged.
- dependency-cruiser cannot resolve the `@story-host` alias in the two story pages (warning).
- In opted-in local development a user outside the allowlist sees the panel buttons until the first refused read removes them.
- `infra/development/launcher.test.mjs` can fail intermittently when its port helper hands out one port twice.

| ID | Owner | Required witness |
| --- | --- | --- |
| P01 | Parent | Exact dependency pin and frozen install; targeted build/typecheck of design-system, stories-web, story-workbench-web, Web and API with actual package scripts; clean `next typegen && tsc --noEmit` in ordinary release, no stale `.next/dev/types`; repo dependency/web rules, changed lint/format and `pnpm repo:footprint --base <actual base>`. Explain replacement/removal and estimate delta. |
| P02 | Parent | Existing Workbench unit tests plus T02 stable center/identity/revocation/reconnect/history and in-place row update; no duplicate mutation or query stream; bounded polls; private text inert; preview unavailable still correct. Existing E2 held cases are not claimed passed. |
| P03 | Parent | Actual API unit tests, local registration fixtures and launcher config tests, release-incompatible config exits before startup import/telemetry/DB with either forbidden flag, even empty or under forged development-poc (fixed refusal marker and no fixture network-attempt sentinel); launcher tests assert hostile inherited inspection/preview variables absent at Worker process, with normal role and Admin behavior preserved. Default app excludes all dev routes; local ordinary/admin registration path retains auth guard, ownerTag, no-store and concealed refusal. Existing Admin tests retained. |
| N01 | Acceptance | In disposable actual repo checkout run normal and opt-in `next dev` and ordinary `next build` with opt-in flag set; production standalone runtime with flag set. Game routes remain, opt-in dev deep link exists, normal dev/release dev route absent. Inspect real route manifests, static and server chunks, standalone traced files, dev HTTP/client exports and unique inspector implementation witnesses; no inspector implementation in release. Shared CSS not a disclosure. Build with no flag also qualifies. No stale generated type references. |
| N02 | Acceptance | Build real `infra/images/Dockerfile.api` from clean committed source, inspect final image filesystem (not only compiler output) and release route/forged config tests; no API `src`, dev controllers/modules or inspection-capable local entry; no stale dev `dist` or copied source; ordinary health and API behavior, public exports and required migration/runtime closure preserved. Explicit local dev/admin native starts under isolated profile with existing TLS/watch path. Do not touch current stack. |
| N03 | Acceptance/W6-11 | One shared W6-11 T01/T04 harness: ordinary release `pnpm --filter @offscreen/web test:e2e workbench/deployment-gating.spec.ts --workers=1`, then `OFFSCREEN_E2E_PROFILE=workbench pnpm --filter @offscreen/web test:e2e workbench/access.spec.ts --workers=1`, in disposable worktree and sequentially owned PostgreSQL/Redis/S3/Temporal resources. Ordinary release control main + next start excludes inspection; local positive profile dev-main + opt-in next dev uses real native HTTPS loopback rewrite, fresh synthetic inspector users and existing scripted funding. See exact [T01/T04](../../wave-vi-first-playable/w6-11-joint-qualification/TASKS.md) mapping. Browser test using provider-free admitted story: launch with no admitted id normal, designated launch and Now panels, toggle left/right/both, keyboard resize and narrow selection, player subtree state stable and no duplicate command/charge, active/held/failed/terminal and history retained, reconnect/silent/offline fallback (native typed heartbeat reaches EventSource without advancing cursor; healthy idle stream does not trip watchdog), cross-story and session/owner change/refusal, unauthorized story/no designation leaves normal center and no data, no stale body. Real designation-revocation race remains W6-10 native G02 until a permitted producer exists; browser denial/reconnect rendering can additionally use the existing route fault fixture (label it a client witness, not native revocation proof). Standalone deep link same components. |

W6-10 retains its actual exact content/revision/diff, per-read audit, replay audit, queued-delivery revocation, erasure/withdrawal, preview ACL and native proof gates. E3 cannot qualify or activate those by mock content. Any actual inspection data exposure outside current approved path blocks affected integration. No final full workbench claim until W6-10 and joint qualification satisfy the intended content coverage. Keep nonblocking M01/L01 reconciliation in docs and final receipt; no extra design review. Independent packet readiness completed (pass 02); one built-result review after actual source, corrective confirmation only for affected blocking findings.
