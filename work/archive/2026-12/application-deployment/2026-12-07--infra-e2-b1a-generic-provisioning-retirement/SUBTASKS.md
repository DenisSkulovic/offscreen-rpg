# INFRA-E2-B1a | task queue

Base SHA: `3a23a33037b8d5906a6ca857305ff316bca10c31`; latest: must recheck.
Change state: planned, not commissioned.
Contract owners: [CHANGE](ISSUE.md), [SOURCE-MAP](SOURCE-MAP.md), [PROOF](VERIFICATION.md).
Shared path lock: MONO (T04, T05).
Tasks: T01 → T02 → T03 → T04 → T05 → T06 → T07, strictly serial; selected task: none.

Every task: re-run its SOURCE-MAP closure line first. Stub every host command. Never spawn a real `kind`, `kubectl`, `docker`, `helm`, `pnpm` or `bash` child. Delete unused imports and helpers left behind. Commit per task.

## T01 | Retire OBS partial-install gate | PLANNER-READY

DEPTH=PATCH.

May write:
- delete `infra/verification/smoke/observability/partial-install.mjs`;
- edit `infra/verification/smoke/observability/{proof.mjs,proof-host.mjs,tests/proof.test.mjs}`;
- edit `docs/technical/platform/observability-native-infrastructure.md` L11, L171, L184, L205;
- edit `docs/runbooks/kubernetes-observability.md` L67.

Anchors: [SOURCE-MAP §OBS](SOURCE-MAP.md#obs-partial-install-anchors-13-list-re-verified).

Steps:
1. In `proof-host.mjs`:
   - Remove `'partial-install'` from `PROOF_GATES`, `GATE_WORK_MS`, `GATE_RESERVE_MS`, `DISRUPTION_GATES` and `IMPLEMENTED_GATES`.
   - Delete `sourceEnablesE2`, the `e2Enabled`/`runPartialInstall` input docs and the admission block L782–795.
   - Change `receiptCleanup` to `partial.cleanup ?? cleanupOk`.
   - Delete the runner branch L1055–1076.
2. In `proof.mjs`:
   - Delete the imports at L18 and L27, the branch at L77–91 and the dependency at L137–140.
   - Remove `partial-install` from the usage string.
   - Keep the order: `parseProofCli` → `refuseProofInvocation` → `gateImplemented` → `createEvidenceDirectory`.
3. In `proof.test.mjs`, delete the blocks named in SOURCE-MAP and the helpers and constants they leave unused. Change L800 to `assert.equal(gateImplemented('partial-install'), false)`.
4. Add the T01 negatives in [PROOF](VERIFICATION.md#t01).
5. Docs:
   - L11 and L67: drop "legacy partial-install".
   - L171: delete the A9 special-path sentences.
   - L184: keep A9 only as historical evidence via the existing immutable acceptance link.
   - L205: remove `partial-install.mjs` from the tree.
   - Keep the L72 ensure partial-state refusal.

Check: `node --test infra/verification/smoke/observability/tests/proof.test.mjs`. The persistence, outage, resources, signals, health and developer tests must pass unchanged.

Stop if any non-partial-install test needs editing beyond removing the `runPartialInstall` key.

Receipt: deleted test names, pass/fail counts, negative results.

## T02 | Retire provisioning verifier | PLANNER-READY

DEPTH=PATCH.

May write:
- delete `infra/verification/provisioning.mjs` and `infra/verification/provisioning.test.mjs`;
- edit `infra/verification/diagnostic.mjs` L299.

Delete both files and the allowlist entry. Keep `diagnostic-engine.mjs` and `OBSERVABILITY_SUPERVISOR_MS` (`diagnostic-live.mjs` L32; diagnostic still uses it). Leave `infra/platform/observability/identity.mjs::OBSERVABILITY_ENSURE_SUPERVISOR_MS` untouched; OBS owns that file. Record it as an orphan for OBS.

Check: `node --test infra/verification/diagnostic.test.mjs tools/verification/suites/infra/adapter.test.mjs`. The existing negative at `adapter.test.mjs` L55–69 must stay unchanged and pass. The closure grep returns only that test.

## T03 | Status-only infra CLI | PLANNER-READY

DEPTH=PATCH.

May write:
- `infra/environments/infra-cli.mjs`;
- delete `infra/environments/infra-progress.mjs` and `infra/environments/infra-cli-operation.test.mjs`;
- `infra/environments/infra-cli.test.mjs`;
- `infra/environments/infra-presentation.mjs`, `infra/environments/infra-presentation.test.mjs`;
- `infra/verification/diagnostic.mjs` L301.

Apply [SOURCE-MAP symbol disposition](SOURCE-MAP.md#infra-climjs-symbol-disposition).

- `INFRA_COMMANDS = ['status']`. `up` and `plan` give `unknown command` with exit 2 from the parser.
- `dispatchInfraCli` returns exit 2 with no call for any parsed command other than `status`. Delete the fall-through at L1019.
- `runInfraCliArgv` has no tracking branch.
- Help shows status only. It is labelled legacy recovery status (read-only), with one line pointing to `docs/runbooks/deployment-testing.md`.
- `formatInfraResult` keeps status only. Delete the plan/up formatters, and the allowlists only they used. The `nextStatusCommand` text at L175 is unchanged.

In `infra-cli.test.mjs`:
- Delete the tests at L1127, L1183–1300, L1497, L1506, L1938, L1984 and L2009.
- Rewrite the parser and help tests (L965–1055, L1162) to use `status`.
- Delete the `DEV_CLUSTER_CLI`, `RELEASE_CLUSTER_UP`, `buildInfraEnsurePreview` and `runInfraUp` imports.
- Add the T03 negatives in [PROOF](VERIFICATION.md#t03).

In `infra-presentation.test.mjs`, delete the plan and up tests (L122–228) and the L3 import.

Check: `node --test infra/environments/infra-cli.test.mjs infra/environments/infra-presentation.test.mjs infra/platform/observability/tests/install.test.mjs`. Helm-skipped tests stay skipped exactly as at the base.

## T04 | Planner slice, selectors and capability rows | PLANNER-READY (MONO lock)

DEPTH=PATCH.

May write:
- `infra/environments/platform-plan.mjs`, `infra/environments/platform-plan.test.mjs`;
- delete `infra/environments/dev/platform.mjs`;
- `infra/verification/{verify.mjs,verify.test.mjs,CAPABILITIES.md}`;
- `scripts/repo-tools/infra-layout.test.mjs` L33.

Steps:
1. Cut `platform-plan.mjs` down to the [slice](SOURCE-MAP.md#platform-planmjs-slice).
2. Rewrite `platform-plan.test.mjs` to cover selection only:
   - keep the L441 test;
   - restate each selection fact from the deleted planner tests as a `parsePlatformServiceSelection` case: `none` → `[]`; `core` per profile; `all` per profile; explicit mixed input reordered to catalog order; dev rejects `gateway`; unknown service; duplicates; alias mixing; non-string;
   - assert exact `OPTIONAL_EXCLUDED_SERVICES` and `PLATFORM_SERVICE_CATALOG`;
   - assert that `buildPlatformPlan`, `runPlatformPlan`, `corePhases`, `defaultPlatformRunner` and `runEnsurePreflight` are not exported.
3. `verify.mjs`:
   - Keep the `platform-plan` suite file list unchanged.
   - Remove CL-03, PL-01 and PL-02 from `SCENARIO_TIER_MAP` and `SCENARIO_SOURCE_SUITE_MAP`. They stay in `CATALOG_SCENARIO_IDS` as untiered NOT-RUN. Their source evidence was the deleted generic ensure planning. Intended consequence: `diagnostic.mjs` L145–147 maps services to PL-01/PL-02/PL-03, and `tools/verification/suites/infra/adapter.mjs` L150–160 then reports PL-01/PL-02 as NOT-RUN `live-not-authorized` instead of fixture-backed. Stop if `diagnostic.test.mjs` or `adapter.test.mjs` asserts the old status.
   - Keep PL-03 → `platform-plan`. Justification: the suite keeps `infra/platform/temporal/tests/{readiness,install,namespaces}.test.mjs` and the PostgreSQL temporal-persistence test, which are exactly the row's "native Helm installer/readiness" sources. This keeps the original sources, not a substitute.
4. `verify.test.mjs`:
   - assert CL-03, PL-01 and PL-02 rows have neither `tier` nor `sourceCoverage`;
   - assert PL-03 is `SOURCE` and maps to `platform-plan`;
   - assert every file in `SOURCE_SUITE_DEFINITIONS` exists.
5. `CAPABILITIES.md`:
   - L7: delete "diagnostic and provisioning remain distinct".
   - L21–23: status becomes "source mapping retired with the generic ensure (INFRA-E2-B1a); live NOT-RUN".
   - L24: owner becomes "Temporal installer/readiness source tests (`platform-plan` suite)".
   - L26: drop "optional `--rabbitmq` provisioning".
   - L27: drop "via `pnpm infra:up --services observability`".
   - L29: owner becomes "selection parsing only; no generic ensure planner".
   - L72: unchanged, because its files remain.
6. Delete `infra-layout.test.mjs` L33. Keep L70–71 and L953.

Check: `node --test infra/environments/platform-plan.test.mjs infra/verification/verify.test.mjs infra/verification/verify-operation.test.mjs infra/verification/diagnostic.test.mjs scripts/repo-tools/infra-layout.test.mjs`. For `infra-layout`, only the baseline INF-MOVE-MAP failures may remain.

## T05 | Root aliases and offscreen routes | PLANNER-READY (MONO lock)

DEPTH=PATCH.

May write: `package.json` L58–59, `scripts/repo-tools/root-command-surface.test.mjs`, `scripts/repo-tools/offscreen.mjs`, `scripts/repo-tools/offscreen.test.mjs`.

Steps:
1. Delete the two scripts.
2. In the surface test, move `infra:plan` and `infra:up` from REQUIRED to FORBIDDEN. Add: no root script value matches `/infra-cli\.mjs (up|plan)\b/`. Do not touch the HOR-LEG-01 assertions.
3. In `offscreen.mjs`:
   - `cluster` accepts `list|status`; `platform` accepts `status` only. A removed verb goes to `refuse` before `observeAll` or `delegate`.
   - Delete `clusterStart`.
   - Update HELP.root, HELP.cluster and HELP.platform. Keep the `--services` parse for status.
   - Leave the `release`, `dev`, `postgres` and `obs` cases byte-identical. `release` belongs to B1b.
4. `offscreen.test.mjs`:
   - Replace the platform plan/up cases at L56–71 with status-only.
   - Replace the cluster-start test at L158–176 with the T05 negatives in [PROOF](VERIFICATION.md#t05).
   - Adjust the L37 and L44 help/malformed lists.

Check: `node --test scripts/repo-tools/root-command-surface.test.mjs scripts/repo-tools/offscreen.test.mjs`.

## T06 | Component pages that named the generic route | PLANNER-READY

DEPTH=PATCH.

May write:
- `infra/platform/temporal/README.md` L12;
- `infra/platform/postgres/README.md` L13, L79;
- `docs/runbooks/kubernetes-temporal.md` "Plan, render, install and repeat";
- `docs/technical/platform/temporal-infrastructure.md` L57, first sentence;
- `docs/runbooks/kubernetes-observability.md` "Plan, ensure, and read-only status";
- `docs/technical/platform/observability-native-infrastructure.md` L122.

Rules:
- Keep the read-only `infra:status` and offline `infra:render` commands.
- Say once that the generic `infra:plan`/`infra:up` route is retired and that the component installer is not an ordinary operation until its B2 group.
- Keep the historical observations, such as the 66 s and 2 s Temporal runs, labelled as observations.
- Link the old procedure by its base-SHA URL.
- Delete the postgres L13 row and the L79 line.
- At L122, describe the installer's behaviour without the alias.

Receipt: the list of sentences changed. Flag kubernetes-observability L12–16 and observability-native L122 for OBS confirmation; they are outside the §13 line list.

## T07 | Operator pages and closure gate | PLANNER-READY

DEPTH=PATCH.

May write:
- `infra/README.md`, "Recovery-only navigation" generic-activation bullet;
- `docs/technical/platform/infrastructure-operator-experience.md` L21–25;
- `docs/technical/platform/local-developer-platform.md` L34;
- `docs/technical/platform/rabbitmq-native-infrastructure.md` L65, L75;
- `docs/runbooks/local-development-platform.md`, only if it still names a removed command.

Rules:
- Delete the B1a commands and the schedule link from A's bullet.
- In the routes list, drop `cluster start` and `platform plan|up` and the "preflight of cluster start" clause.
- At L34, status only.
- At L65, drop the `platformRunnerSpawnTimeout` and `provisioning.mjs` clauses.
- At L75, state that no generic platform route exists.
- rabbitmq L51 is NO-OP: it is a past integration file list, not an instruction.

Then run the [closure gate](VERIFICATION.md#closure-gate).
