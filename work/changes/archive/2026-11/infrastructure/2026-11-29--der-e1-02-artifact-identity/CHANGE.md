# DER-E1-02 | Admitted immutable Worker artifact and exec identity

**Status:** Done at source scope 2026-11-29; native NOT RUN (not authorized). Commissioned on `change/der-e1-02-artifact-identity`, base `ed6333a1a`; source T01 `a96a4dbea`, T02 `f8cf69420`, T03 `810062918`; READY (dependency-gated on 01, satisfied at `ed6333a1a`); retained in [independent pass 02](../../../../../designs/archive/developer-environment-reliability/implementation-record/committee/readiness-02.md). **Baseline:** `eb38918dbb42dca0033b8e2a09db34c83188fdcb` (`main`). **Target:** `implementation/developer-environment-reliability` (create only on commission); individual Change branch/worktree. [Group register](../../../../../designs/archive/developer-environment-reliability/implementation-record/README.md).

**Outcome:** prove the image that is actually admitted and executed, not a separately compiled host bundle. Close A4/A5 at artifact/readiness/exec boundaries. Depends on 01's exact session incarnation contract; 03 owns subsequent evidence measurement. Preserve existing record/binding schema, strict all-node loader and optional rollout lifecycle. No new bundle build in receipt verification. Existing ordinary/release image behavior unchanged. Receipt composition validation uses actual image bytes and installed dependency graph; no provider call.

**Dispatch:** [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md) · [EXECUTION](EXECUTION.md).

Coordinator owns bounded task receipts, exact scoped diff, assigned checks, serialized join and normal retirement. No live Docker/Kind/SQL/Temporal/provider operation, registry migration, tenant deletion, release edits, or changes outside write ownership. Injected fixtures only. Canonical documentation and evidence reconciliation belong to acceptance lead at joined tip; do not race the concurrent technical-knowledge renewal. Report any material source drift, unsafe intermediate state or failed required check to planner. No new queue selection.

## Closure receipt (2026-11-29)

**Proof (injected fixtures only, no live operation):** PROOF command, seven suites, 226/226 PASS (`der-agent-artifact` 20, loader 35, host/Tilt/startup/readiness suites, `qualification-native` + `qualification` 59). Full `tools/dev-environments/test` 622/624: the two failures (`dev-docker-context`, `dev-toy-breaker-campaign`) are identical at `ed6333a1a`, outside 02 scope. Native NOT RUN; no credit toward the 17-case oracle.

**Material deviations (none Critical/High):**
- T01 also updated existing `infra/images/distribution/kind-image-loader.test.mjs` (stale agent evidence fake and `docker run` flag-order assertion); `defaultRun` gained an optional `maxBuffer`.
- T02 also updated existing fixtures `dev-agent-generation`, `dev-agent-proof-session`, `dev-agent-status-wiring` tests, and forwards `verifyImage` in `tools/dev-environments/src/cli/dev-tilt.mjs` (one line) so selected status obtains the fresh proof.
- T03: replay code unchanged (existing `.Id` inspect and run-by-ID already satisfy the contract once journal `imageId` is the Docker target); old unique-configId rule in `admittedArtifact` dropped.

**Open items transferred:**
- Medium: `loadApp` stale-composition refusal has no direct test (not exported; reads `dist`). 03 or acceptance lead to cover when qualification driver is touched.
- Medium: `docker run <sha256 image ID>` form is asserted by fakes only; first live proof is the owner-authorized native run.
- Acceptance lead: reconcile `docs/technical/platform/developer-environments.md`, `docs/technical/platform/agent-worker.md` and runbooks (fresh per-boundary image verification cost, cooperative pre/post exec fence, not atomic remote exec admission).
- 03 may dispatch after this join; native qualification remains separately authorized.
