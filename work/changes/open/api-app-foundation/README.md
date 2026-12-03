# API-D01 | Proposed construction breakdown (simplified)

**Standing:** owner/coordinator requested pre-ratification design and scope correction, 2026-12-03. Inspected published `main` `ec72419fd9c71329ec94043064d39ad33447ece4`. Not implementation packets, Ready, commissioned or selected. Proposed target `implementation/api-app-foundation`, created only by accepted Design commission from verified main. [API-D01](../../../designs/open/api-app-foundation/README.md) · [Runtime](../../../designs/open/api-app-foundation/RUNTIME.md) · [HTTP](../../../designs/open/api-app-foundation/HTTP.md). Existing seven records retained, no new work selector or branch. No source, dependency, live proof or data mutation authorized.

## Source dependencies and proof owners

| Change | Outcome | Source predecessor / external hold |
| --- | --- | --- |
| [R1-01](api-d01-r1-01-runtime-host/CHANGE.md) | Concrete main startup/native close, health, auth-only settlement/admission, caller custody | R1 defended/ratified, installed native settlement and census |
| [R1-02](api-d01-r1-02-dev-supervisor/CHANGE.md) | API child TERM30s/post-kill5s (unchanged) | accepted budget + Dev owner; no R1-01 source needed for offline checks |
| [R1-03](api-d01-r1-03-deployment/CHANGE.md) | Ordinary API image/env, startup uses live, role probes/grace | R1-01 and R1-02 postconditions for combined deploy; infra assignment |
| [H1-01](api-d01-h1-01-http-transport/CHANGE.md) | Native transport, actual route parser, safe errors/UUID/Zod | R1-01, accepted H1/installed evidence |
| [H1-02](api-d01-h1-02-version-openapi/CHANGE.md) | Explicit URI versioning, Swagger JSON artifact only | H1-01, exact compatible Swagger/dialect |
| [O1-01](api-d01-o1-01-observability-binding/CHANGE.md) | Shared native SDK + one LoggerService and native pino-http binding | R1/H1 source, OBS accepted actual exports; R1-03 API shim absent before enabled path |
| [A1-01](api-d01-a1-01-authn-cutover/CHANGE.md) | Exact real AUTHN binding and legacy retirement, final internal health | R1/H1; accepted AuthN/DB/Web seams, native transport/capacity/settlement/IP/cutover |

R1-01 and R1-02 independent source Changes; both needed for joint R1 deployment. H1-01 -> H1-02. R1-03 and H1-01 source scopes differ except any shared env/config correction; serialize actual overlaps, native H1 proof requires image/ingress. O1 and A1 not business predecessors of each other; serialize overlapping main/app/http/manifest/lockfile edits. Full E1 acceptance depends on real integrated proof, not another construction Change. No provisional scope authorizes dispatch; follow [design gate](../../../../.agents/rules/target-driven-renewal.md#gate-before-implementation-planning). Final packets use existing CHANGE/TASKS/SOURCE-MAP/PROOF where warranted after independent defense and owner acceptance. No fake Ready or empty companions.

## Portfolio ownership collisions

| Boundary | API owns / offers | Counterpart owner |
| --- | --- | --- |
| Ordinary API Docker CMD, obsolete env shim, migration CLI closure | R1-03 exact scope; no shim deletion for others | Infra/Worker/DB (other targets/Job) |
| Helm/API probe and grace/env, shared values/profile/fixtures | R1-03 exact API slice or transfer to designated infra Change | Infra/WEB/WRK; shared file one writer |
| compile-watch resolver | R1-02 API-only branch and tests | Dev/WRK; worker budgets untouched |
| Gateway, Next rewrites/Proxy, legacy installer/markers | API exact bridge/final routes and private/public distinction only | WEB/infra own edge/installer and native proof, one coherent cutover |
| DB admission / schema / migration tools | API minimal native DB contract and actual AuthN promise cap; no DB redesign | DB/AuthN owner; schema/CLI/export compatibility and transaction proof |
| OBS package/SDK/collector | API one native LoggerService, early UUID/native pino-http completion log | OBS/infra own common SDK/export/privacy, actual admission |
| package manifests / lockfile | approved API bindings only | all owners; serialize integration and preserve others' changes |

No global admission queue, lifecycle framework, managed-DB mandate, third health endpoint, propagation sleep, second telemetry stack, fake body-bearing route or live docs endpoint. Auth-specific fail-fast active set for two real borrower call sites (initial 10 per pod, no queue) doubles as physical settlement witness; proof of actual SDK no-detached-work, fanout/capacity and bound required. Native middleware/transport close not a business completion event. Do not copy API cap/deadline values into Worker/Next. Infra scope assignments remain to be reconciled by coordinator; no shared deployment rebuilding here.

## Remaining planner decisions / evidence

1. R1 exact installed native Nest/Node/better-call and real disconnect/guard settlement specimen, factory/other caller census. Known tagged evidence and selected algorithm in RUNTIME and R1-01; no local install or runtime visibility. No new managed wrapper, no blanket promise cancellation.
2. H1 exact Helmet/Swagger compatible versions, native parser-to-filter/response and Node receive timeout sweep proof; test-only fixture path, real spec artifact. Native public setters with default sweep, not strict 15s wall clock. No library choices delegated.
3. A1 latest AuthN exact four routes, native request adapter and package/DB contract proposed. Initial gate scope/cap selected as test envelope, not capacity proof. Latest AUTHN native toNodeHandler/JSON-parser candidate preferred; tagged setResponse raw error/detached pump requires discriminating safety/settlement proof or planner-approved fallback, exact protocol header/cookie/body proof, provider deadlines, actual DB fanout/settlement and trusted ingress. DB may simplify its internals separately; no extra queue/semaphore. Joint Web/edge health retirement and legacy caller/schema/session compatibility. No public activation on unsafe/unknown behavior.
4. O1 accepted shared startup/logger exports and SDK tuple/early module loader, privacy-safe native signal proof, one LoggerService/native pino-http completion binding; no automatic HTTP tracing or RED histogram in E1, remove obsolete API shim before enabled telemetry; no second SDK or Pino stack. Collector enrollment separate.
5. Actual local caller/manifest/image/renderer/env producers (remote code search previously empty despite known callers); preserve migration/transaction, dev and release custody. No deployment/install/occupied reset or real provider use in these proposals. Coordinator assigns shared infra owner and reconciles release edge/installer separately.

## Execution and acceptance

Once scope reconciled, independent defense and ratification, exact candidate/caller/installed evidence, finalized source maps/tasks/proof and readiness, then named commission. Claude Code Sonnet parent per repo policy, one bounded task at a time by default, Haiku deterministic utilities/checks; no research swarms or architecture delegation. One Change branch/worktree, serialized join; no queue update. Local build/typecheck/tests + real process/HTTP/socket proof; separately authorized owned native DB/image/Service/Gateway/rollout proof; preserve privacy, failure semantics and real auth/session/transaction integrity. R1/H1 private compatibility bridge not public qualification. All tests/native evidence NOT RUN; no source mutations. Latest counterpart evidence [AUTHN E1](../../../designs/open/authn/E1-DRAFT.md) `202aae84…`, [WEB E1](../../../designs/open/web-app-foundation/E1-DRAFT.md) `abc65168…`, [OBS SDK](../../../designs/open/observability/SDK-INTEGRATION.md) `602440b4…`, [WRK register](../worker-pod/README.md) `d12c5224…`; snapshot evidence, not publication locks on their drafts. Parent API design supersedes older proposals. R1-02 unchanged budgets/record.
