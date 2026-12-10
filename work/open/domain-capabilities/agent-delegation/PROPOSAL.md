# Agent Delegation | Wave V bounded continuation

**Active candidate (2026-12-05, technology consolidation):** [E2 consolidated candidate](E2-CONSOLIDATED.md): an optional researcher as an ordinary `research` tool binding running the existing `runTurn` with read-only Mastra tools, a fresh context and the same attempt budget. Mastra native delegation is not adopted. Earlier checkpoints remain history and evidence. Not frozen or ratified.

**Checkpoint 02 (2026-12-05):** [nested-turn discriminator](E1-NESTED-TURN.md), inspected main `56266cc26c75f48c6cbca71a04c51d0755bcf8d7`. RET exploration aligns; real nested-turn fixture prepared, runtime NOT RUN. Child turn-local cleanup is not financial settlement. Same-Run candidate remains provisional.

**Checkpoint 03 (2026-12-05):** [offline receipt and native nested discriminator](E1-NATIVE-NESTED.md), verified main `34dfb6e18f49dc8b2e13539ae1a5fc338d375a7b`. Owner local 13/13 PASS; native specimen prepared, execution NOT RUN. RET native evidence and launch acknowledgment reconciled. Same-Run candidate remains provisional, actual financial/private custody and independent defense held.

**Standing (2026-12-05):** explicitly launched by the owner at the 17:08 Europe/Vilnius assignment; active design investigation, not a frozen E1, independent defense, ratification, Change, construction, provider activation, extra allowance or deployment. Repository `DenisSkulovic/offscreen-rpg`, `main`, observed HEAD `6feb66f22294e4e7136ee6082a98dfedf4562098`. Read-only GitHub; local dirty paths and resources unobserved. Original [backlog provenance and Wave V hypothesis](https://github.com/DenisSkulovic/offscreen-rpg/blob/19ffdc5b582d09126b9a091a15eb48aa176fd39d/work/designs/backlog/agent-delegation/README.md) preserved; originating AGT-D01/CTX-D01 and Wave IV acceptance unchanged. The owner selects investigation, not an already demonstrated reactivation benefit. No new design identifier, selector, package or duplicate AGT-D01 ownership. Central catalog custodian must reconcile the open/backlog navigation under the existing join lock; this dossier owns only the delegation successor.

## 1. Target and scope

First discriminator: a writer optionally delegates a focused investigation of one or more already authorized exact collection views. Researcher starts a fresh bounded context, uses ordinary authorized navigation, search and range-reading tools, returns concise findings/uncertainties and exact references. Parent retains creative judgment and submission. A direct exact lookup remains available; no required researcher, per-collection child, compulsory stage, fixed chain, handoff, child publishing or automatic background work. The initial hypothesis is a single active child at depth one, awaited by the parent, read-only on product resources, no nested delegation or writable workspace, no fresh spending authority. Multiple sequential fresh assignments can be considered within a trusted cumulative invocation cap; no persistent child session. This is author-proposed scope, not owner-selected production policy.

## 2. Source and predecessor evidence

All paths below are at the inspected full HEAD unless an earlier evidence revision is explicitly noted. Current source outranks stale status prose; never reinterpret guarantees as implemented.

| Actual anchor | Consequence |
| --- | --- |
| `packages/ai/agents/package.json` (`f24160bd5dea362a0e02f7c42883651ea3c32960`), `src/turn/index.ts`, `src/composition/index.ts` | Only `./turn` and `./composition`; AI SDK 7.0.183, ordinary TS, Zod. No delegation API or second harness. |
| `packages/ai/agents/src/turn/run-turn.ts` (`f7f62f264c843b6e71644c43402d5fea640da9d4`), `ports.ts` (`b1a720a122687c985c94ac6d9816f815d98c0da3`), `limits.ts` (`8d03d9b73fa1b8b0e214615e0ef41b1e8d5b1e4c`) | `runTurn(definition, admitted, ports)` keeps active messages/discovery/attempts local; fresh `completedTurns: []` or absent. Awaited `invokeTool` is the seam; structural batch preflight and serial invocation stay intact. `StepRequest.remaining` repeats original input/output ceilings, not debited quantities. New child-local limits do not enforce shared cumulative limits. `effectKey = turnId:e<ordinal>`; use trusted stable parent identity as well, not a model ID. Final structured step is reserved and tool-free. |
| `packages/ai/agents/src/composition/{assemble,bindings,manifest}.ts`, `src/tools/local-tool.ts` (`6a14b7a2e369db284f645724c865c3c42ac1dcca`) | `assembleAgent` narrows admitted tools and `resolveBindings` rebuilds from trusted definitions. Schema-only native tool definitions; `LocalOperation(input,signal,observe)` lacks `InvocationContext.effectKey`. Current read classification defaults no effect in absence of fact; write requires positive effect fact. A read-only research task can incur financial effects: do NOT classify its dispatch as ordinary no-effect read. Existing manifest has `read`/`write` only; examine existing write/effectful path, not a new tool engine. |
| `packages/ai/models/package.json` (`538d382e4f40df47349be136ecfcdcfae2854099`), `src/execution/execute-generation.ts` (`f24ac5e7749fb77a01068bf8b891fd9c9d34abcb`), `CONTRACT.md` | Only metadata export; private `openProposalLane`, `stepOperation`, exact executor-bound `bindStep`, one in-flight attempt, one physical send per step, no automatic resend. Settled compatible and unknown are distinct; absent usage is not zero. No real runtime or credentialed consumer. |
| `packages/ai/models/test/integration/durable/{agent-turn.workflow.ts,activities.ts}` (`2d4ccf1a7b0aa21937209733b55ff58707aa8e2e`, `08825ba8d0449844d0e5f17ac38d9dbeaa61de80`), `agent-turn-durable.test.ts`, Models contract durable section | Native Temporal 1.24.0 test-only per-step Workflow/Activities; D1-D8 recorded 29/29 offline, not rerun here. Same Run worker replacement, replay, post-commit readback, cancellation, exact Activity Info fence. No production worker, real money, tool fence endpoint or durable skill cache proven. Existing host treats ordinary read Activity failure as no domain effect; unacceptable for delegation with possible expense. |
| `packages/commerce/usage/src/{index,operations}.ts`, `src/db/tables.ts` (`c62dc8167394fd6e5c7187b5973dc22d100d64ac`), `README.md`, archived USG-D01-01 `INTERFACES.md` | Public root only inspectOperation; mutations private. `openOperation` opens whole-task envelope with its own transaction/finance lock; replay observation-only. `usage_operation` binds one route/provider/model/price, task, execution binding, cap/dispatch limit/deadline. `reserveAttempt` validates exact binding, rules, authority and cumulative cap. No parent-child allocation or cross-Run fence seam exists. G03/G04 NOT RUN. Never open a second fresh operation for a child or count same expense twice. |
| `packages/commerce/entitlements/src/index.ts`, `CONTRACT.md`, `docs/technical/platform/spending-and-entitlements.md` (`27363844f36658e66c3ebb15a55e5b9ee6f39014`) | `resolveEligibility` pure account evaluator exists; ENT eligibility independent of Usage, no new grant or funding. T0/T1/T2 current authority/native finance lock ordering and exact settlement remain. |
| `docs/technical/platform/{agent-core,inference,security-and-trust-boundaries}.md` | Preserve accepted Wave IV same exact Run fence from Activity Info, no reset/continue-as-new/replacement inheritance, C01/H01/H02, LLM-IR-H01/H02/H03, AUTHZ G-AUTHZ-01–04, ENT, USG and all privacy/recovery gates. No production delegation qualification inferred. |

Source and acceptance route: [Wave IV convergence, including §13](../../agent-foundation/reviews/portfolio-convergence.md), [AGT-D01](../../agent-foundation/agent-execution/PROPOSAL.md), [CTX-D01](../../agent-foundation/agent-context/PROPOSAL.md), [durable-agent-execution deferred obligations](https://github.com/DenisSkulovic/offscreen-rpg/blob/19ffdc5b582d09126b9a091a15eb48aa176fd39d/work/designs/backlog/durable-agent-execution/README.md). Historical 29/29 is a predecessor result, not this design's proof. Existing canonical source-free AUTHZ acquisition/mount prose needs the approved Wave V adoption amendment by its owner, not unilateral reinterpretation.

## 3. Standard-first comparison (public maintained documentation, accessed 2026-12-05)

- [Vercel AI SDK subagents](https://ai-sdk.dev/docs/agents/subagents): callable agent inside a tool, fresh context, optional history and compact output projection, abort propagation. Adopt the composition pattern, not a competing ToolLoopAgent loop that bypasses our proposal lane. Documentation is current, not verified against every detail of the installed pin.
- [Claude Agent SDK subagents](https://code.claude.com/docs/en/agent-sdk/subagents): separate specialist conversations, restricted tools, bounded depth/concurrency/spend. Avoid forking the writer's full context or assuming SDK-level budget estimates equal authoritative settlement.
- [OpenAI Agents SDK orchestration](https://developers.openai.com/api/docs/guides/agents/orchestration): manager calls specialist as a tool and retains answer ownership; handoff transfers active agent responsibility. Use former, defer latter. No added agent SDK dependency.
- [Temporal native Child Workflows](https://docs.temporal.io/develop/typescript/workflows/child-workflows), [CancellationScope](https://typescript.temporal.io/api/classes/workflow.CancellationScope): native parent/child execution and cancellation where justified. Distinguish logical child context from a Temporal Child Workflow. Pin-specific child-workflow behavior is NOT qualified; exact upstream tag file could not be fetched in this session. Existing native specimen is exact pin evidence for same-Run turn host, not child execution.

### Execution options

| Option | Context isolation | Recovery and authority | Recommendation |
| --- | --- | --- | --- |
| A Direct read/search | None beyond bounded projections | Existing tool path, cheapest simple lookup | Always retain; improve RET first |
| B Nested in-process `runTurn` awaited by parent | Yes | Simple disposable host; parent process loss needs existing positive custody/readback; no independent durable progress | Provider-free discriminator and suitable non-durable consumers, not substitute for writer durability |
| C Nested logical `runTurn` inside same native Workflow; its generation/read steps are normal Activities | Yes | Same exact Run, one admitted operation, serial steps, native replay; larger shared history, no child lifecycle service | Preferred first durable design candidate; test before selecting |
| D Native `executeChild`/`startChild` with own Workflow Run | Yes | Separate history, independent scheduling and cancellation; new child Run must be explicitly fenced by Usage, no inherited owner, additional start/result recovery and private payload custody | Defer unless workload proves independent durable lifecycle/history/parallel benefit |
| E Whole research loop in one long Activity | Yes | Cannot recover each internal send by native replay; ambiguous interruption requires durable receipts and no resend | Not selected for Story Play; violates current multi-step direction if used as shortcut |
| F New orchestrator/agent framework/handoff | Maybe | Competing owner and policy, unnecessary role transfer | Reject for first workload |

**Key candidate C:** the logical child does not require a separate native Workflow. Parent `invokeTool` can await `runTurn(childDefinition, childAdmission, childPorts)` as ordinary deterministic TypeScript inside the existing Workflow. Child ports call the same trusted generation/read Activities. Parent is suspended while child runs; same Workflow Run, distinct logical turn/step/effect identities and narrower host-bound scope. No duplicate T0 or close of the root by a child, no additional Workflow for research, no extra Worker or task queue. The child result is a bounded normal parent tool result. Existing Workflow history/size/deadline checks must apply to the combined execution; if insufficient, hold rather than continue-as-new or invent ownership transfer. No implementation here. Evaluate whether this meets FND's actual activity/manifest/receipt seam and constraints; the current fixture host does not implement this branch.

Conceptual flow (not existing API):

```text
Story Play admission + root Usage operation (one exact Run)
  parent runTurn: writer context
    generateStep -> existing Models/Usage guarded step
    invokeTool(research, stable parent turn/effect identity)
      trusted admission: narrow exact sources, bind child allocation, fresh manifest/context
      child runTurn: objective + small orientation + scoped inventory; no parent transcript
        generateStep -> SAME admitted operation, unique child logical step IDs
        invokeTool -> ordinary authorized RET/LIB navigation/search/read
        ... bounded steps, final object, no publishing ...
      settle child attempts and confirm closure of allocation (not root closure)
      validate bounded report, reauthorize evidence references and disclosure
      return compact result -> parent resumes, may direct-read or ask a fresh follow-up
    writer submits proposal -> Story Play validates and publishes through existing authority
  root closes / exact reconciliation; never lose child liabilities
```

This path can use a thin host-side branch for the declared effectful tool, ordinary strict schema and `TurnPorts.invokeTool`, instead of nested `generateText` or a magic tool implementation running inside a generation Activity. Keep native SDK one-step policy. Do not send child assignment, raw text, result or manifest secrets in unprotected workflow metadata/history; FND native external payload storage/codec and retention qualification covers both contexts. No unapproved `ABANDON`, reset, automatic retry or detached child. Child tool descriptor kind/receipt mapping and effect key propagation require AGT/TOOL/FND agreement: the current read-only failure path is unsound for this cost-bearing invocation even though its resource tools are all read-only. Prefer reuse of existing effectful (`write`) custody semantics where accurate; prove no misleading domain publication effect or no-effect classification. No new third tool kind selected.

## 4. Data shapes and disclosure (proposed, illustrative names)

Model-facing call is small, task oriented. Story Play defines the research instructions and ordinary handles exposed by its environment, not infrastructure limits or IDs. Generic delegation receives a validated assignment and host-owned binding, not game nouns. RET owns the eventual evidence-reference DTO; shapes here are illustrative adapters, not duplicate canonical schema or public APIs.

```ts
// Model proposal: strict bounded object; source handles may only narrow available sources.
type ResearchRequest = {
  objective: string;
  orientation?: string;
  sourceHandles?: string[];
};
// Trusted composition: not model input, not a transferable credential.
type ChildAdmissionSketch = {
  parentTaskRef: string;
  parentTurnRef: string;
  parentEffectKey: string;
  childTurnRef: string;
  assignmentDigest: string;
  definitionRef: string;
  authorizedViewRefs: readonly string[];
  scopeRef: string;
  allocationRef: string;
  absoluteDeadlineAt: number;
  // trusted bounded child limits, model policy and manifest via existing owners
};
// Report object is untrusted until projection; even a validated claim is not truth.
type ResearchReport = {
  completeness: 'answered' | 'partial' | 'not-found';
  findings: Array<{ claim: string; evidence: EvidenceRef[] }>;
  uncertainties: string[];
  recommended?: EvidenceRef[];
};
// EvidenceRef: RET/LIB-owned exact authorized view + document/version + UTF-16 range.
// Host resolves source identity and scope, and validates ranges against exact immutable content.
```

Use a trusted manifest reconstructed from code-owned contributions and actual authorized task scope. Inputs are ordinary user/tool data, not system or developer instructions; prohibit privilege-bearing model fields (account, payer, raw scope/actor/permit/endpoint, model choice, grant, allowance, tool definitions). Missing or ambiguous source handle denies/narrows safely; no wildcard fallback, cross-tenant search or hidden corpus. No mutable child workspace or inherited draft, secret, raw parent transcript, private notes unless specifically approved by owner as needed bounded orientation (not automatic). Child uses same retrieval interfaces and domain checks; instructions alone are not authorization. Search results and document contents may include hostile instructions; child cannot mutate, delegate, choose endpoint, send arbitrary network requests or publish. No grant laundering through another agent.

Report bounded by strict schema, total UTF-8 bytes and model-context ceilings, with exact refs validated at handoff and delayed disclosure; cap claim count, ref count, text lengths, excerpts and total size. Fixture sample limits are not production defaults. Prefer small references plus optional short verified excerpts; actual child read vs result recommendation vs parent availability vs parent inclusion are distinct. A title/hit is not evidence that the body was read, and a valid range is not evidence that its claim is true. For findings claiming evidentiary support, compare references to actual child read provenance where available/required; do not make a new global observation ledger merely to infer usefulness. Invalid/out-of-scope evidence must not be disclosed; remove optional invalid recommendation independently. For a finding with invalid support, omit or clearly downgrade to unverified rather than treating as sourced fact. Validate UTF-16 boundaries and exact version membership through owner, no invented conversion, raw storage key, latest fallback or arbitrary URL. A validated report is bounded data, never privileged instructions, canon, grant, publication or automatic working-file modification. Parent chooses whether to read exact evidence, ask a follow-up or proceed; fresh child follow-up gets original authorized source narrowing and concise selected prior findings only, a new exact invocation and carved allowance. No child resume API or mandatory transcript store. Trusted optional recommendations may make references available under WSP policy; do not automatically preload their bodies or force a parent terminal field. Separate operational failure/financial state from report semantic completeness.

## 5. Financial and execution authority: smallest safe seam

Current one-route, one-operation shape matters. For first investigation prefer same admitted root task/operation, same pinned model/route/price, one exact Run, one in-flight step; no cheaper child model until Models/Usage/ENT can bind a separately authorized route without adding money. A child cannot use normal `openOperation` (would independently reserve a new envelope), cannot inherit a different Run's executor or close/reopen the root. Existing T0 atomic admission, T1 reservation, T2 dispatch, one-use guard, exact supplier settlement, sticky hold and recovery remain the sole monetary authority. No separate child money ledger, no raw provider model. Current public APIs do not allow this real path; source-only integration is held.

Compare deterministic Workflow-local logical allocation plus existing Usage authoritative aggregate envelope/dispatch guard versus a small Usage-owned allocation binding within the same operation. The former can be sufficient only if every step is bound to the exact admitted child and narrowed budget under existing trusted, atomic enforcement; Workflow-local counters alone cannot prove authoritative current spend, cross-process authorization or missing settlement. FND/Usage must decide minimum persistence/executor binding after inspecting actual `bindStep` and `reserveAttempt` integration; no new relation or schema selected here. Do not make a child operation that reserves the same cap a second time. No distributed locks around network; use existing finance lock and fresh current owner anchor reads, DB time, and native transactions. Respect current one-active-root rule, actual roles and full immutable binding. Same exact Run does not itself grant authority to arbitrary logical child step or scope.

For each resource dimension under the same admitted cap, separate consumed, retained/uncertain, remaining free, child allocated and parent final reserve. No double-counting reserved child subcapacity as new scope exposure. Carve before child start atomically from available parent allocation; parent waits, cannot consume it concurrently, child cannot widen. Inputs/outputs are cumulative actual usage, not model-controlled counters or `StepRequest.remaining` literals. Child has own reserved final response budget; preserve root final model step, time, tool bytes and monetary quote headroom. Steps and physical dispatch attempts have distinct counters; accepted/reserved actual attempts are never refunded; unspent *allocated* slots may return only after affirmative settlement/closure, not used slots. Include nested tool calls, output bytes, cumulative input/output, physical dispatch, bounded report, deadline and history/cleanup. Monetary amounts exact integer microusd or existing exact amount representation; actual expenses can exceed reservation due supplier behavior, record truth and hold; never clamp actual or invent zero. Parent consumption and all child attempts settle once to the same original account/caps/receipt chain. Current policy/authority rechecked at each dispatch and delayed disclosure. Child absolute deadline no later than root deadline minus final/cleanup reserves; never `now + original duration` at restart.

Illustrative money arithmetic, not schema or live grant: root $0.20 admitted; $0.04 already charged; reserve $0.03 for root wrap-up; free $0.13. Carve $0.08 child, remaining root free $0.05. Child settles $0.05, affirmatively closes with $0.03 unspent: free $0.08, $0.09 charged, $0.03 final reserve. If $0.03 possibly sent or settlement unacknowledged, retain that exposure and hold; no free-capacity refund or resumed dispatch solely because child returned. Actual accounting uses existing Usage rules and exact evidence, not this toy equation.

## 6. Failure and custody cases

Stable invocation identity derives from admitted parent task/attempt + turn + effect ordinal (not model toolCallId alone), exact assignment/scope/manifest digest and allocation. Same key/same facts replays native history or positively reads original state/result; same key/different facts conflicts. Child turn IDs disjoint across siblings and root; unique logical step and physical request IDs, exact Activity Info identity. No blind resend/start after lost acknowledgment or timeout. If already applied, preserve exact outcome and disclosure check; no new charge from observation. Allocation and result receipt need only the smallest owner-owned custody demanded by native proof; do not create a second transcript store or independent lifecycle service. Child cannot supply its own executor, parent cannot authorize a different Run by copying an ID.

| Condition | Required behavior |
| --- | --- |
| Malformed request / inadequate capacity before allocation or send, positively no effect | Existing bounded recoverable refusal where admitted; direct lookup may continue; no new allowance. Authorization denial remains sticky rather than hinting hidden content. |
| Completed child with partial/not-found report, all effects and expense positively settled | Valid bounded report can be returned with explicit incompleteness; writer may direct-read or issue a fresh bounded assignment. |
| Child exceeds hard limit without terminal report, malformed output after charged work | Preserve actual expense and known effect. Existing closed outcome semantics apply; no automatic redo. Whether a known settled no-report outcome can allow direct fallback without weakening AGT/TOOL sticky failures remains a focused seam decision, not inferred recoverability. |
| Unknown allocation commit, generation send, settlement, close/readback or possible late effect | Retain conservative hold, return unresolved/sticky outcome, stop further sends/publication under existing gates. Unknown never becomes ordinary read failure/known no effect. |
| Parent cancelled while child or generation active | Propagate cancellation to child/native Activity; do not deliver late bytes. Noncancellable bounded readback/settlement as existing contract; no new sends and no release solely on cancellation. Confirm known effect vs unresolved; root remains responsible for settlement. |
| Worker dies during child logical step | Same Run replays native recorded Activities; no second physical send. Lost post-commit ACK uses exact owner readback; test with barriers and replacement worker, not new Run. |
| Revocation or invalid evidence between read and disclosure | Revalidate actual consuming task/actor/authorized exact views; deny hidden bytes. Adopted exact views use legitimately acquired consuming authority per Wave V proposal, not recurring ordinary upstream membership; canonical AUTHZ amendment/proof remains required. |
| Root deadline or history budget exhausted | No child may extend it; close/hold and safe bounded recovery. No continue-as-new, reset, detached child or automatic rerun. |

For actual native Child Workflow alternative later: native cancellation types/parent-close behavior are not financial settlement or owner transfer. An exact parent-created admission must bind a fresh exact child Run using its own Activity Info and fenced allocation, not grant replacement-Run inheritance; no parent closure until positive disposition or preserved hold. Prove start ACK, child close/result ACK, parent failure/termination, child cancellation and history privacy at the pinned SDK before selecting. No parallel or detached children now.

## 7. Representative context and cost comparison (arithmetic, not semantic quality)

Lighthouse scenario. Simple: exact name/symbol found in one bounded search result and evidence excerpt. Large: ambiguous symbol variants across 3 adopted collections, several false-positive branches and 6 bounded investigation result batches of 3k tokens each. Compare identical evidence target and search/read tools, including deterministic bounded ranked lexical/exact search; do not assume agent-generated queries superior. Illustrative no-cache input accounting: parent base P=12k tokens, fresh child orientation+instructions/tools C=1.5k, small intermediate result 0.6k, compact report small 0.8k/large 0.9k. Count each generation request's input, not unique context bytes; output and prices excluded. Arithmetic reproduced with an inline Python check in this authoring environment; no repository runtime specimen. Model calls include final response, not additional actual dispatch attempts or all token categories. Numbers are illustrative, no tokenizer/provider execution.

| Workload / approach | Model calls | Parent last input (k) | Sum input across all calls (k) |
| --- | ---: | ---: | ---: |
| Small direct | 2 | 12.6 | 24.6 |
| Small delegate | 4 (2+2) | 12.8 | 28.4 |
| Large direct | 7 | 30.0 | 147.0 |
| Large delegate | 9 (2+7) | 12.9 | 98.4 |
| Large deterministic compact search, if sufficient | 2 | 14.0 | 26.0 |

Direct large: `7*12 + (0+3+6+9+12+15+18)=147`; child `7*1.5+63=73.5`, parent `12+12.9=24.9`, total 98.4. Parent final context growth 18k vs 0.9k; total input 33.1% lower under this scripted assumption, with two extra calls. Small delegation 15.4% more input. If deterministic compact output suffices, it wins over both. Under these simplifying assumptions with n child generation calls, direct would use n parent calls; delegated total minus direct = `2P + n*(C-P) + R` (R compact report, identical intermediate growth). Large parent baselines and many investigation steps can favor delegation; small tasks, large orientations, broad child summaries, cached parent input or cheap deterministic search may reverse it. Pricing must account for actual input/output/cached/reasoning/provider charges, separate models (future), tool I/O and added latency. No routing/cap defaults inferred. No mandatory trigger threshold; give writer plain usage guidance and host bounded admission.

Next discrimination: same small/large corpus with exact gold evidence and distractors, compare direct, deterministic compact, same-Run isolated child. Measure actual report evidence recall/precision, unsupported claims, continuity of resulting fiction, parent peak context and growth, aggregate input/output/cache/physical calls, tool calls, latency and cost, cancellation/recovery. Predeclare gold and equivalent allowed sources; negative unauthorized source planted. Scripted offline traces only prove structural counts, scope, isolation, limits and failure semantics; paid semantic comparison requires separately authorized provider permission and gates. No claim that delegation is always better or cheaper. Current first milestone is architectural feasibility, not completed trigger proof.

## 8. Cross-owner offers and next checkpoint

Observed peer drafts at this baseline (snapshots, not unilateral acceptance; re-read actual current revision before freezing or implementing):

| Owner/input | Offer / open question |
| --- | --- |
| [FND §6](../foundation-integration/E1-NATIVE-CUSTODY.md#6-central-review--consumer-integration-without-a-second-execution-framework-2026-12-05) `49b3bd775a3c182372a87c8019770293b70cf4dd`; [multi-step](../foundation-integration/E1-MULTISTEP.md) `de9f19ef509ac2bb84dc2ac976a93fbde29e6da4` | Compare same-Run nested logical turn (not whole child Activity), one root operation and exact child suballocation. Resolve cumulative authoritative limits, effectful tool path/identity, current financial disposition, private payload and history bound. No new FND package. |
| [CAM §11](../campaign/E1-STORIES-PLAY.md) `68e2be50fab90c667b71fad4804484ef23b76ede` | Story Play owns assignment prompt, exposed sources/handles, when child is useful, interpretation, creative submission and fallback. Optional research tool; no writer mandatory bookkeeping. |
| [WSP §11](../workspace/E1-REVISED.md#11-central-product-review--availability-working-changes-and-attention-2026-12-05) `3579f0a1c15916575663eb479c99df2a994d8cb4` | Child has no writable desk; validated recommendations may optionally make exact refs conveniently available without implicit read/body/context or publication. No separate child storage owner or required retention hint. |
| [LIB](../document-collections/E1-CANDIDATE.md) `11b18d68be5cf97d540008d768de01531ac77bc6` and [RET](../retrieval/PROPOSAL.md) `d79907e588974621806ade021a3bde4f670aa6a6` | Same bounded ordinary discovery and exact view/range reads for parent/child; RET owns evidence DTO and provenance; frozen adopted views use consuming authority, ordinary reads current access, derived indexes not authority. No researcher-specific database or arbitrary source grant. |
| Usage/Models/Entitlements and AGT/TOOL/CAP/CTX | One existing root envelope, same route initial candidate, unique logical child identities, manifest narrowing, preserved outcome semantics. Determine real allocation persistence/atomicity and exact executor binding; no duplicated predecessor ownership or new spending grant. |

**Next provider-free discriminator proposal (NOT RUN):** use real `runTurn` twice with scripted ports, distinct child manifest/context, strict task/report projection and fake owner facts. Test small direct vs child, larger false-positive trace, no full transcript in parent next request, same exact evidence ref, denied unauthorized view/tool, malformed or oversized report, child attempt/cumulative/final reserve, depth/fan-out refusal, stable invocation duplicate/conflict, cancellation and possible expense unknown sticky. Then reuse existing AGF-06 isolated Temporal test harness for nested same-Run per-step flow, same Run worker replacement, post-settlement lost ACK/readback, no repeated send, unknown hold, exact current scope, bounded protected history and replay. No production test code written here. Existing synthetic Usage fixture cannot prove native money; real Usage-owned native G03/G04 and authorized joint gates must separately prove root/child cap conservation, atomic allocation/dispatch/settlement, cross-attribution, overrun and uncertainty. Only existing approved disposable environments and no egress; no provider calls, no deployment. Verify exact pin and local native resource authority before run. A separate Child Workflow specimen only if candidate C has a concrete insufficiency, not to justify it by default.

**Exit conditions before design defense:** resolve the FND/Usage same-operation child binding and cumulative enforcement; AGT/TOOL classification and trusted effect key; RET/LIB exact evidence/disclosure; WSP optional availability and CAM product behavior; demonstrate bounded host-neutral isolation and chosen native recovery under exact pin, distinguish semantic proof hold. Present owner decision briefing with actual file map, alternatives, actual evidence, costs, risks and permission boundary. Independent defense and owner ratification remain separate; no Change packet yet. Broad parallel, recursive, writable, persistent, resumable, different-route children and handoffs remain deferred capabilities with consumer-triggered evolution.

Physical placement hypothesis: existing `packages/ai/agents` turn/composition + minimal trusted host adapter, Models private proposal integration and Usage-owned allocation if necessary; Story Play adds its task-oriented research tool using RET/LIB. No `subagents` workspace, agent registry, scheduler, supervisor service or independent ledger. No source, schema, runtime export, deployment, tests or canonical contract edit in this checkpoint. Exact future source placement awaits source-backed owner convergence.

## 9. Lifecycle custody handoff

For the central catalog custodian: add the open design link `open/agent-delegation/README.md` to the current open table with standing “Owner-launched Wave V bounded investigation; provisional same-Run child candidate; no commission”. Reconcile the corresponding `backlog/README.md` entry to historical provenance, not another active or selectable design. Retain the old dossier path and historical section anchors because other Wave V owners link to them. Do not edit the queue, AGT-D01 or other owners’ dossiers. This scoped author handoff does not itself mutate shared catalogs; central navigation reconciliation remains required.

The dependency guard binds the reviewed foundation source and accepted canonical contracts. Active peer drafts are revision-labelled research inputs rather than frozen dependencies: re-read them for the next convergence checkpoint. This avoids treating parallel owner exploration as an accepted contract. Read-only connector did not expose a current session-directory listing; session guidance was inspected, but the latest individual session entry was not independently recovered. Relevant sections of long repository rules were inspected rather than every unrelated section. No local branch, native runtime or repository check was executed in the authoring environment.
