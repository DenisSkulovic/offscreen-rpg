# Agent-resilient engineering | MONO-D01 continuing design

**Standing:** in progress, 2026-12-09. Owner direction: strengthen the repository's mechanical enforcement of engineering conventions across all coding agents. This is a working design direction and continuation register, not a new Undertaking, full design defense, blanket construction commission, or replacement for the ratified MONO-D01 design. Existing compact Changes and their receipts retain execution and acceptance custody.

**Source baseline:** `DenisSkulovic/offscreen-rpg`, integration branch `main`, published `1c897890ebfc4a9b374d3b7c4cdb64620acb9d3a`. Models correction candidate `d6913b8f377d3a22ff8ca001f9e6b073e360c965` is on `change/DEV-07E-02B-models-lint`, not joined at this checkpoint. Refresh published main and applicable instructions before resuming; local dirty paths and running workloads were not inspected by ChatGPT.

## 1. Owner intent

The repository itself should refuse code that violates agreed standards. Agent instructions are necessary, but an instruction remembered differently by several models is weaker than a deterministic check that applies to everyone. Make ordinary, safe, readable implementation the path of least resistance; make incorrect imports, unsafe async operations, avoidable type escapes, inconsistent conventions and unauthorized dependency changes difficult to introduce.

This is harness engineering in service of a maintainable product, not an exercise in maximizing lint rule counts. Preserve the tired-engineer test, native framework conventions, simple responsibilities and meaningful comments. Prefer established tools and their native configurations, then a small local rule only for an important invariant not expressible otherwise. No custom quality platform, duplicated task runner or artificial wrapper proliferation. Stronger enforcement must never weaken authorization, financial custody, transaction boundaries, idempotency, privacy, recovery, release isolation or credible production performance.

## 2. Target enforcement model

| Layer | Target | Mechanism |
| --- | --- | --- |
| Immediate feedback | Consistent formatting and recognizable syntax | Prettier, standard ESLint, editor integration |
| Semantic correctness | Async safety, safe typed boundaries, exhaustive states, proper errors | Strict TypeScript; native type-aware typescript-eslint |
| Readability and structure | Consistent names, exports, control flow and framework idioms | Native ESLint, selected Unicorn and SonarJS rules after qualification |
| Architecture | Explicit package ownership, no forbidden imports, cycles or hidden dependencies | dependency-cruiser, package exports, existing ESLint boundary rules |
| Frontend | Correct Hooks, rendering purity, query/cache patterns, Next conventions | Installed React Hooks, Next and TanStack plugins; evaluate full recommended presets |
| Hygiene | Detect dead code, unused dependencies and unnecessary duplication | Knip; evaluate maintained duplication analysis (e.g. jscpd) |
| Security | High-confidence insecure patterns, accidental secrets and vulnerable dependencies | Evaluate maintained SAST/secret scanning (e.g. Semgrep, CodeQL, Gitleaks) and native dependency audit; select rather than duplicate |
| Verification | Focused tests and actual negative witnesses, repeatable assembled-tree checks | Existing unit/integration/E2E suites, native pnpm/Turbo tasks and CI |
| Enforcement custody | Ordinary feature agents cannot quietly weaken their own gates | Review-controlled config changes, narrow justified exceptions, required checks and protected integration where available |

Use a fast syntax/formatting feedback path and a deeper semantic check on completed work. Whole-repository verification belongs at an appropriate integration boundary; use native affected selection/caching only with sound inputs. A local Git hook is useful feedback, not a security boundary: direct pushes, API clients and `--no-verify` may bypass it. Investigate actual GitHub ruleset/required-status availability before claiming remote rejection. Do not introduce paid services or change repository access settings without explicit approval.

Introduce rule families in bounded Changes: inspect installed exports and actual source; qualify allowed and prohibited cases; measure current debt and cost; correct source without changing its contracts; enable the rule; verify the assembled tree. New debt must not become an indefinite exemption. Prefer a simple native preset with justified framework overrides, not a manually maintained copy of every preset. Existing historical evidence must not be rewritten merely to meet production style. Do not silently hide active code, weaken compiler options, add meaningless `await`, use casts, dummy names, empty wrappers, suppression comments or split cohesive transactions just to turn a report green. Genuine exceptions need a narrow reason and relevant proof. Complexity/size metrics are initially review signals, with enforcement thresholds selected only after real source sampling; do not reward threshold gaming.

## 3. Completed work and current evidence

The DEV-01–19 labels below are the existing developer ecosystem working tracker, not new Design or Change identifiers. Detailed receipts remain in the existing Changes and archive. Counts describe measured revisions, not perpetual promises about moving main.

| Work | Current standing |
| --- | --- |
| DEV-01 | Node runtime and `@types/node` alignment; merged |
| DEV-02 | ESLint cleanup: remove retired identities and redundant config blocks; preserve actual client/server guard; merged |
| DEV-03 | dependency-cruiser cleanup: remove retired identity rule, retain necessary boundary rules; merged |
| DEV-04 | Knip 6.53.0 installed and entrypoint config refined; advisory, residual specimen noise and unused exports/dependencies remain |
| DEV-05 | Shared TypeScript Node and web presets; 30 workspace configs converged; merged |
| DEV-06 | Node source maps and native Cursor/VS Code attach configuration; API image excludes first-party maps; actual IDE attachment remains unqualified |
| DEV-07A–C3 | Prettier across maintained app/package files; correct Node runtime globals; safe imports, const and unused-import cleanup; merged |
| DEV-07C4 | 2,785 braces corrections across 412 changed-file occurrences in seven batches; standard TS/TSX `curly: ['error','all']` enabled, `work/designs/**` excluded for this rule alone to preserve evidence; joined at `73457cbe2` plus archive/receipts |
| DEV-07C5 | Standard ESLint inventory: 84 errors, 5 warnings, 0 fatals at measurement; published inventory and installed-preset comparison; targeted corrections remain |
| DEV-07E-01 | Native typed qualification accepted and archived, joined `fc509e737`; no permanent typed rule activation |
| DEV-07E-02A | Four API/Worker async findings corrected, joined at `b7f44a00f`, closure `1c897890e`; reported joined API 123 and Worker 25 tests pass |
| DEV-07E-02B | Three Models corrections built at `d6913b8f3`; source and regression diff reviewed; not yet joined at dossier baseline; reported 143 unit and 19 provider-free step-invoker tests pass |

### Native typed ESLint qualification

Installed toolchain at the qualification: ESLint 10.10.0, @eslint/js 10.0.1, typescript-eslint 8.70.0, React Hooks 7.0.1, Next plugin 16.3.5, TanStack Query plugin 5.91.2. The effective rule inventory measured about 72–73 enabled error rules for typical backend TS, 83 for web feature TS and 92 errors/14 warnings for the Next app. See [standard inventory and capability study](../../../changes/open/monorepo-engineering/dev-07c-5-eslint-standard-remaining/CHANGE.md) and [typed qualification](../../../changes/archive/2026-12/other/2026-12-09--dev-07e-01-native-type-aware-eslint/CHANGE.md).

Across five backend production-source scopes, native `projectService` passed eight positive/negative rule witnesses, with zero project-service errors. Standard: 3.9 s / 648 MiB peak RSS; five typed rules: 17.7 s / 1.79 GiB; strict + stylistic presets: 17.8 s / 1.85 GiB, 324 total errors. These are agent-reported scoped measurements, not full-repository performance guarantees. The five-rule run exposed 16 findings gross (11 floating promises, 3 exhaustive switches, 2 non-Error throws); five prior Nest DI type-import false positives disappeared with real type information, so net additional errors were 11. Never change runtime Nest DI imports to type-only merely to silence syntax-only lint.

## 4. Immediate continuation: typed enforcement

1. Integrate the reviewed DEV-07E-02B candidate through the normal compact Change lifecycle, preserving concurrent main. Source review confirms guarded optional cancellation, nonblocking redirect cancellation and Error normalization retaining original Error identity/cause. The provider-free test intentionally throws a string to exercise rejection; a future test lint policy should recognize this narrow negative witness, not broadly exempt tests. Reported tests have not been independently executed by ChatGPT. Error message normalization does not establish that every downstream serializer redacts `cause`; retain existing sensitive-data boundaries.
2. DEV-07E-02C: correct the remaining nine initial typed findings in Story Play, from the archived exact inventory. Preserve nonblocking preview drain, bounded stream queues, authorization and heartbeat cleanup, settlement rollback and recovery. Inspect actual current source and decide exact corrections before delegating. Explicit switch cases must preserve current fallback semantics. Replace the internal abort Symbol with an identity-preserving Error sentinel if confirmed safe. Do not turn optional preview into a blocking paid-step dependency or invent helper layers to satisfy lint.
3. Activate the five qualified rules as errors for the qualified backend production scopes: `no-floating-promises` (`ignoreVoid: false`, `checkThenables: true`), `no-misused-promises`, `await-thenable`, `switch-exhaustiveness-check`, `only-throw-error`. Use native projectService, preserve all existing rules, prove failure/pass witnesses, no new project errors, verify current main. Scope is an initial rollout, not the final coverage. Keep fast and typed checks discoverable; do not permanently run an archived experiment config as the production gate.
4. Extend semantic coverage to the remaining maintained workspaces, frontend and tests. Named test tsconfigs do not establish native projectService discovery: verify actual parser behavior and complete compiler graph. Models inventory identified 11 of 18 test files outside direct include globs; follow imported files and actual project ownership before declaring missing coverage. Prefer standard TypeScript project structure or explicit native parser project selection where needed; no broad `allowDefaultProject` glob or test exclusion to avoid repair. Preserve provider-free, paid and live test authority boundaries.
5. Target native `strictTypeChecked` plus `stylisticTypeChecked`, retaining only justified framework/contract overrides. Audit the effective merged rules, including overrides that may erase explicit custom options. Work by rule family, beginning with unsafe assignments/arguments/returns/member access, unnecessary assertions, exhaustive state handling, and error semantics. Follow with readability/style families. The 324-error specimen is a starting point, not a full inventory; broader qualification and activation remain open.

## 5. Remaining enforcement and developer ecosystem roadmap

| Lane | Remaining work / completion condition |
| --- | --- |
| DEV-07C5 | Refresh 89-finding standard inventory; remove genuine dead code and redundant assignments, preserve error causes, resolve import/regex/empty-block/redeclaration cases based on actual semantics. Reconcile syntax-only Nest DI false positives through typed mechanism. Do not remove suppressions used by another active quality config. Establish honest maintained-code baseline. |
| DEV-07E | Complete typed rollout above, including appropriate test and frontend coverage. |
| DEV-07F | Enforce readable control flow (nested ternary, needless nesting), identifier/file/export conventions and selected native stylistic rules. Evaluate maintained Unicorn and SonarJS at compatible exact pins. Measure complexity, nesting, file/function size and duplication; select useful checks and exceptions, not hard quotas by fiat. |
| DEV-07G | Qualify full installed React Hooks recommended preset on real React source, fix findings, enforce suitable purity/immutability/effect rules. Review existing Next/TanStack warning/error coverage and actual framework constraints. |
| DEV-07H | Review and correct dependency-cruiser warning-level boundaries (cycles, deep imports, schema purity, resolution); promote justified rules to errors. Validate package exports, ownership and forbidden dependency patterns using positive/negative specimens. Retain financial/SQL/browser/workflow safeguards. |
| DEV-07I | Select maintained security static analysis and secret scanning; qualify high-confidence rules; review suppression governance and configuration custody. Investigate GitHub required checks/rulesets and available permissions. Avoid logging credentials or sending private source to an unapproved external service. |
| DEV-07D / DEV-08 | Establish required maintained-source lint, format, typecheck, relevant tests and architecture checks in CI and integration; existing CI lints web only. Resolve existing failures truthfully; consolidate redundant dependency graph execution without losing modulo-256 error-count safeguard. Verify fast local feedback and actual remote enforcement. |
| DEV-09 | Verify intentional PostgreSQL 17 CI versus 18 local version policy, align only where appropriate. |
| DEV-10 | Evaluate native dependency automation (Renovate/Dependabot), pinned versions, safe update grouping and review; no automatic broad upgrades. |
| DEV-11 | Converge root command surface and developer runbooks to actual current behavior; remove stale instructions after checking callers. |
| DEV-12 | Simplify bespoke local infrastructure launcher using native Compose/configuration while preserving checkout isolation, DB privileges, financial designation, secrets and explicit lifecycle gates. |
| DEV-13 | Evaluate replacing custom workstation-monitoring collector/reporting with maintained native monitoring; preserve legitimate WSL/Windows correlation, retention, privacy and operational requirements. |
| DEV-14 | Examine remaining custom verification runners and replace/retire redundant mechanisms with established test/task tooling after caller and proof transfer. |
| DEV-15 | Evaluate Testcontainers or native test lifecycle for relevant integration fixtures; no migration without demonstrated benefit and preserved fault/recovery cases. |
| DEV-16 | Improve test execution, coverage and reporting; fix recorded flaky test and Admin watch qualification gap; operationalize Knip and evaluate duplication detection; use meaningful behavioral/negative coverage rather than arbitrary global percentages. |
| DEV-17 | Retire obsolete infrastructure and scripts only after actual consumer and recovery-obligation inspection and owner approval. |
| DEV-18 | Measure and improve native developer watch responsiveness, including build dependency behavior and stale output recovery. |
| DEV-19 | Investigate safe automatic Worker reload/graceful drain; existing manual restart decision remains binding until a safer qualified successor is accepted. |

The earlier MONO-D01 heavy release/pruned/native qualification obligations and DEV/INFRA counterpart ownership remain independent. Do not infer completion of those obligations from successful source linting. Preserve existing backlog and avoid duplicating its detailed records here.

## 6. Working method and completion

Continue one bounded Cursor Change at a time for shared tooling and source cleanup. ChatGPT or an equivalent planner reads actual source, decides the correction and proof, reviews the published diff, and authorizes integration. Cursor performs bounded edits and focused checks. No speculative rewrites, paid research swarms or new review stages for settled mechanical work. Serialize shared manifest/config/lock/CI writes, preserve concurrent feature construction and all uncommitted work. Normal Git join lock, non-force pushes and exact candidate receipts apply.

This direction is complete when maintained code is mechanically held to the agreed strong type, style, structural and security conventions, existing debt is corrected or explicitly justified at the narrowest necessary site, and ordinary agent Changes cannot reach the authorized integration boundary while introducing violations. Verify actual positive and negative witnesses and the joined-tree checks. Human review still owns necessity, domain semantics, simplicity, financial/security correctness and trade-offs; no green report substitutes for those judgments.

References for the approach: [OpenAI harness engineering](https://openai.com/index/harness-engineering/), [harness engineering for coding agent users](https://martinfowler.com/articles/harness-engineering.html), [typescript-eslint typed linting](https://typescript-eslint.io/getting-started/typed-linting/), [shared configs](https://typescript-eslint.io/users/configs/), [React Hooks lint rules](https://react.dev/reference/eslint-plugin-react-hooks). Use current upstream evidence and installed versions for each adoption decision. No additional tools are selected for installation merely by being named here.
