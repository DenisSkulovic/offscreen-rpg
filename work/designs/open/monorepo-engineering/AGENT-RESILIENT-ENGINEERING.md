# Agent-resilient engineering | MONO-D01 continuing design

**Standing:** in progress, 2026-12-09. Owner direction: strengthen the repository's mechanical enforcement of engineering conventions across all coding agents. This is a working design direction and continuation register, not a new Undertaking, full design defense, blanket construction commission, or replacement for the ratified MONO-D01 design. Existing compact Changes and their receipts retain execution and acceptance custody.

**Source baseline:** `DenisSkulovic/offscreen-rpg`, integration branch `main` refreshed at `ca14bf4f0cc6e29923ceb4b4e54b665127ad8bd9` for DEV-07E-04 join (review-time main identical to candidate baseline); DEV-07E-03 activation at `c0c2d892d54c83c38cef92468b286000374cf573`. Refresh published main and applicable instructions before resuming; primary checkout dirty paths on unrelated branches were not disturbed for this closure.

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
| DEV-07E-02B | Three Models corrections accepted at `d6913b8f3`, joined at `cb5c14885`; 143 unit and 19 provider-free step-invoker tests pass on the joined source |
| DEV-07E-02C1 | Story Play stream promise safety; candidate ACCEPT `66b30058d`, joined `b876ef149`; stream unit **28** pass; [archive](../../../changes/archive/2026-12/other/2026-12-09--dev-07e-02c1-story-play-stream-promise-safety/CHANGE.md) |
| DEV-07E-02C2 | Story Play exhaustive state mappings; candidate ACCEPT `2de21b0d1`, joined `2c37a0ae0`; intent/reads-story/working unit **23** pass; [archive](../../../changes/archive/2026-12/other/2026-12-09--dev-07e-02c2-story-play-exhaustive-state-mappings/CHANGE.md) |
| DEV-07E-02C3 | Story Play preview/read abort safety; candidate ACCEPT `a8fa5eec8`, joined `a4f421538`; witness files **74** pass; [archive](../../../changes/archive/2026-12/other/2026-12-09--dev-07e-02c3-story-play-preview-read-safety/CHANGE.md) |
| DEV-07E-03 | Permanent five-rule type-aware ESLint on backend production `src/`; ChatGPT ACCEPT `dc97429a5`; M01 recovery `93126bd6e`; joined `c0c2d892d54c83c38cef92468b286000374cf573`; [archive](../../../changes/archive/2026-12/other/2026-12-09--dev-07e-03-permanent-native-type-aware-eslint/CHANGE.md) |
| DEV-07E-04 | Scoped production standard-rule debt cleared on five backend `src/` globs; ChatGPT ACCEPT WITH MINOR CORRECTIONS of `fcc150fd9`; L01 acquire witness; joined `main` at `fa4a4d489822a8872d72db43c7bd338c6fc84797`; [archive](../../../changes/archive/2026-12/other/2026-12-09--dev-07e-04-green-scoped-production-lint/CHANGE.md) |

### Native typed ESLint qualification and permanent activation

Installed toolchain at the qualification: ESLint 10.10.0, @eslint/js 10.0.1, typescript-eslint 8.70.0, React Hooks 7.0.1, Next plugin 16.3.5, TanStack Query plugin 5.91.2. The effective rule inventory measured about 72–73 enabled error rules for typical backend TS, 83 for web feature TS and 92 errors/14 warnings for the Next app. See [standard inventory and capability study](../../../changes/open/monorepo-engineering/dev-07c-5-eslint-standard-remaining/CHANGE.md) and [typed qualification](../../../changes/archive/2026-12/other/2026-12-09--dev-07e-01-native-type-aware-eslint/CHANGE.md).

Across five backend production-source scopes, native `projectService` passed qualification witnesses with zero project-service errors. [DEV-07E-01](../../../changes/archive/2026-12/other/2026-12-09--dev-07e-01-native-type-aware-eslint/CHANGE.md) exposed **16** gross selected-rule findings (11 floating promises, 3 exhaustive switches, 2 non-Error throws); DEV-07E-02A/B/C1/C2/C3 corrected all **16** on the archived inventories before permanent activation. Five prior Nest DI `consistent-type-imports` false positives disappeared under real type information. Never change runtime Nest DI imports to type-only merely to silence syntax-only lint.

**Permanent enforcement (DEV-07E-03):** `eslint.config.mjs` block `offscreen/backend-type-aware` plus `pnpm lint:typed` on production `src/` only:

- `packages/ai/models/src/**/*.ts`
- `packages/commerce/usage/src/**/*.ts`
- `packages/domain/story-play/src/**/*.ts`
- `apps/api/src/**/*.ts`
- `apps/worker/src/**/*.ts`

Five rules at error: `no-floating-promises` (`ignoreVoid: false`, `checkThenables: true`), `no-misused-promises`, `await-thenable`, `switch-exhaustiveness-check`, `only-throw-error`. Because `eslint.quality.config.mjs` spreads the root config, ordinary `pnpm lint` / `pnpm lint:quality` also apply the typed block on those scopes.

**Witness evidence (maintained config):** seven negative and five positive specimens archived under [DEV-07E-03 evidence](../../../changes/archive/2026-12/other/2026-12-09--dev-07e-03-permanent-native-type-aware-eslint/evidence/); temporary tree specimens removed before publish.

**DEV-07E-03 joined-tree diagnostics (245 production files; historical):** genuine pre-activation standard mode **12** errors / **1** warning / **0** five-rule findings (~0.66 GiB / ~3.5 s); typed-overlay qualification **7** / **5** / **0** five-rule (~1.8 GiB / ~11.5 s). Post-activation join-tree before DEV-07E-04: **0** five-rule findings, **0** parser/project-service fatals; **7** standard errors, **5** unused-disable warnings; `pnpm lint:typed` exit **1** (`--max-warnings 0`); `pnpm lint:web` exit **0** (~1.0 GiB / ~5.9 s).

**DEV-07E-04 fresh baseline on `ca14bf4f` (pre-correction):** **8** errors, **5** warnings, **245** files, **0** fatals. The extra error versus the DEV-07E-03 join receipt is `continue-opening.ts` unused type-only `LivePermissionBinding` import (obsolete after concurrent opening work). Raw JSON: [pre-lint-typed.json](../../../changes/archive/2026-12/other/2026-12-09--dev-07e-04-green-scoped-production-lint/evidence/pre-lint-typed.json).

**DEV-07E-04 joined-tree scoped production lint:** `pnpm lint:typed` exit **0** with **0** errors, **0** warnings on **245** files; **5** pre-existing `suppressedMessages` unchanged (no new suppressions); five selected typed rules remain **0**; `pnpm lint:web` exit **0**. Join JSON: [join-lint-typed.json](../../../changes/archive/2026-12/other/2026-12-09--dev-07e-04-green-scoped-production-lint/evidence/join-lint-typed.json). These remain five-scope agent measurements, not full-repository guarantees.

**Outstanding:** CI enforcement of `lint:typed`; frontend and test typed coverage; native `strictTypeChecked` / `stylisticTypeChecked` presets; broader standard-rule inventory outside the five production globs (DEV-07C5).

## 4. Immediate continuation: typed enforcement

1. **Next:** extend native type-aware coverage to remaining maintained workspaces, frontend production code and tests. Named test tsconfigs do not establish `projectService` discovery: verify actual parser behavior and complete compiler graph before declaring coverage. Models inventory identified 11 of 18 test files outside direct include globs; follow imported files and ownership. No broad `allowDefaultProject` glob or test exclusion to avoid repair. Preserve provider-free, paid and live test authority boundaries.
2. **Then:** qualify and adopt native `strictTypeChecked` plus `stylisticTypeChecked`, retaining only justified framework/contract overrides. Work by rule family from the archived 324-error specimen and refreshed inventories; broader activation remains open.
3. **Carry forward:** provider-free tests may intentionally throw strings as negative witnesses; a future test lint policy should recognize narrow witnesses, not broad test exemptions. Error normalization does not establish downstream redaction of `cause`; retain sensitive-data boundaries. Story Play preview drain, stream queues, authorization, settlement and recovery semantics from DEV-07E-02C remain binding product contracts under lint.

## 5. Remaining enforcement and developer ecosystem roadmap

| Lane | Remaining work / completion condition |
| --- | --- |
| DEV-07C5 | Refresh 89-finding standard inventory; remove genuine dead code and redundant assignments, preserve error causes, resolve import/regex/empty-block/redeclaration cases based on actual semantics. Reconcile syntax-only Nest DI false positives through typed mechanism. Do not remove suppressions used by another active quality config. Establish honest maintained-code baseline. |
| DEV-07E | Five-rule backend production activation done (DEV-07E-03); scoped production standard debt cleared on those globs (DEV-07E-04); test/frontend typed coverage, wider presets and CI gate remain. |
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
