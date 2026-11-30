# NEXT-E1-21 | assigned proof

**Standing: source PASS for injected/pure checks; every native gate NOT RUN.**

- `pnpm --filter @offscreen/api-integration build`: exit 0, 0 TypeScript errors (was 5). The `@offscreen/cache` link in `tools/api-integration/node_modules` was created by pnpm's pre-run workspace linking after the manifest change; no `pnpm install` or lockfile regeneration was run. The hand-edited lockfile importer is NOT validated by `pnpm install --frozen-lockfile` (owner prerequisite).
- `APP_RELEASE_SKIP_DOCKER=1 node --test` (injected fakes): edge-transition 64/64, edge-probe 14/14, web-e1-qualification 23/23, web-e1-artifact-qualification 10/10, release/test suites and gateway setup/long-stream all pass.
- Fence evidence: changed or absent API under a serving release-edge web needs a validated receipt for API-only and joint selection; unchanged generation (rollout evidence, never an annotation), verified cold absence and the legacy warm transition keep their paths; unverified generation refuses; install.sh orders the preflight after the edge lock and before credentials, migration and apply (static test).
- Receipt custody: root, child directory and file validated for owner, type, mode and symlinks, shared by install and qualification.

NOT RUN / owed natively: every kubectl, port-forward, log read and credential send (observe, warm-restore, cold-refusal); `apiGenerationState` and `preflight-api-compat` against a real cluster; `pnpm install --frozen-lockfile` lockfile consistency; G02–G07. Image loads still precede the fence in install.sh (they are node-local, not deployment, credential or migration mutations). The log-start UTC defaults to 15 minutes before the run unless the operator supplies the recorded start. The probe now admits only the fixed synthetic invalid cookie and `v1.player.` tag plus one fixed synthetic SSE path.

External, unchanged: two `dev-slot-startup.test.mjs` failures remain DER-E1-04 custody; the 16 Docker incident record and unlabeled historical ConfigMaps are untouched.
