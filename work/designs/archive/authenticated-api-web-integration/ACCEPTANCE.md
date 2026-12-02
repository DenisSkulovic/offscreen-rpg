# FPC-D08 / D08 E1 | bounded inactive source acceptance

**Owner statement (2026-12-02, verbatim):** “I accept D08 E1 at the bounded inactive source scope of 3786ec56b6f54bed48a22947154a4a9d0861aa51. Authorize integration to main subject to the focused merged-tree gate, lifecycle reconciliation and retirement of clean integrated worktrees. Retain all mandatory native qualification, custody, authorization and activation gates at their permanent technical owners. No native execution, route activation or additional construction is authorized.”

Independent focused corrective source acceptance (ChatGPT): PASS at the accepted candidate; D08-SA-H01, including the mixed-inventory residual, closed at offline source scope.

## Source and integration provenance

| Item | Value |
| --- | --- |
| Accepted source | `3786ec56b6f54bed48a22947154a4a9d0861aa51` on `implementation/authenticated-api-web-integration` (published, read back) |
| Main before integration | `352117da313ff3bde14437970c661e605a80c96d` (latest owner-observed `c12c34f8b35259f7c413a5af199e4f8b88bb78f1` is its ancestor) |
| Integration merge | `702bb1cc5273538419ffa7b16d08ef7a906231a9` (`--no-ff`; sole conflict `work/sessions/README.md` resolved by keeping current main's file intact; 153 files, only `work/changes`, `apps`, `tools`, `infra`) |
| Closure commit | the commit that contains this file and the permanent-owner reconciliation; read the published `main` ref |
| Original dossier | [accepted-source tree](https://github.com/DenisSkulovic/offscreen-rpg/tree/3786ec56b6f54bed48a22947154a4a9d0861aa51/work/designs/open/authenticated-api-web-integration); [original group register](https://github.com/DenisSkulovic/offscreen-rpg/tree/3786ec56b6f54bed48a22947154a4a9d0861aa51/work/changes/open/authenticated-api-web-integration) |

## Delivered (inactive source)

- **Original construction:** 12 Changes / 37 task cards, all joined with archived packets (rows and SHAs in the [implementation record](implementation-record/README.md)).
- **Corrective construction:** three Changes / 12 cards (D08-E1-R01 lifecycle custody, R02 native proof custody, R03 native physical composition), the R02 corrective continuation (C4 scope-callback deadline, C5 controlled client contrast and retained-shell proof) and the R01/R02 S4a join-drift reconcile.
- **Source-acceptance corrections under D08-SA-H01:** (1) per-attempt bound physical namespace identity threaded into the v2 custody guard, preflight, barrier and no-session rollback, with production scale fenced by atomic Deployment UID/resourceVersion/replica JSON-patch preconditions (`06e7343d1`, archived [packet](../../../changes/archive/2026-12/other/2026-12-02--d08-sa-h01-physical-custody/CHANGE.md)); (2) post-plan same-UID confirmation closing the mixed-inventory namespace race (`2d3bf73cc`, archived [packet](../../../changes/archive/2026-12/other/2026-12-02--d08-sa-h01-r-mixed-inventory/CHANGE.md)).

## Previously reported offline evidence (historical, not re-run)

Initial joint source proof api 258/258, web 304/304, tools+infra 284/284; corrective api-integration owner/browser/io/native 111/111; dev-environments 11-file set 446 tests with only the baseline legacy failures; D08-SA-H01 custody-fence 13/13 then 14/14. Reported baseline failures (historical): `dev-tilt` 5, `dev-environment-session` 1, `dev-slot-startup` 1, `dev-toy-breaker-campaign` 1.

## Actual merged-tree gate at `702bb1cc5` (this integration, offline only)

| Gate | Result |
| --- | --- |
| `pnpm --filter @offscreen/api build` (after `^...` dependency build) | PASS |
| `apps/api/test/d08-*.test.mjs` (composition, joint, player, request-lane, wire) | 72/72 PASS |
| `pnpm --filter @offscreen/web typecheck` | PASS |
| Web Vitest: D08 fixture (view, joint, browser, protocol), `d08-profile` (includes disabled ordinary/release profile and unselected-route negatives), `d08-reader`, main story transport and `src/shared/api` regression, `api-origin` | 23 files / 365 tests PASS, plus `api-origin` 9/9 |
| `pnpm --filter @offscreen/api-integration build` (after `^...` dependency build) | PASS |
| `tools/api-integration/scripts/d08-native{,-browser,-io,-owner}.test.mjs` | 17 + 30 + 47 + 17 = 111/111 PASS |
| `tools/dev-environments`: custody-fence 14, lifecycle 52, zero-barrier 107, joint 11, fixture 25, render 10 | all PASS |

No new failure observed. The known unrelated baseline failures were not re-run and are not claimed fixed. **NOT RUN:** native A2/C2, A4, A5, real kubectl/Kubernetes, live PostgreSQL/Better Auth, Chromium native campaign, provider calls, full monorepo suite, route activation. First builds in a fresh worktree needed the workspace dependency closure (`pnpm --filter "<pkg>^..." build`) before the package build; that is a prerequisite, not a code change.

## Limits (retained, not waived)

Bounded inactive source acceptance only. Not native qualification, runtime or release certification, D07/M1 runtime qualification, funded or hostile-tenancy certification. No operation route activated; no new construction. All native obligations (including real Kubernetes enforcement of the Deployment UID/resourceVersion preconditions) stay with their permanent owners:

- [Verification programme](../../../../docs/technical/platform/verification-programmes.md#d08-authenticated-application-integration-e1)
- [Developer environments](../../../../docs/technical/platform/developer-environments.md#d08-owned-application-fixture-launch)
- [API README](../../../../apps/api/README.md#renewed-authenticated-application-e1-d08-bounded-inactive-source), [HTTP contract](../../../../docs/technical/platform/http-api-and-client-contracts.md#authenticated-application-integration-e1-d08)
- [Web README](../../../../apps/web/README.md#d08-authenticated-fixture-bounded-inactive-source), [client boundary](../../../../docs/technical/client/state-and-server-boundary.md#d08-private-fixture-client), [identity](../../../../docs/technical/platform/identities-and-access.md#d08-native-application-actor)

Original architecture, committee verdicts and readiness passes in this folder are frozen historical records; only link targets were adjusted for the move.
