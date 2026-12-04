# AGT-D01 | E1 native bounded turn: convergence candidate

**Standing:** author proposal, not frozen or accepted. Design-only convergence checkpoint. Launch `e7eea966eea395749a337a5392902802e811f37e`; refreshed main `212a01eb54df46c77e1975d408297948d75617ab`. Original investigation baseline `817b2a93bd3874fa14cd1d7d193ce39a49be027e`. Exact upstream source inspected at `ai@7.0.183`; alternative frameworks compared via maintained official documentation, not installed or version-qualified. No provider calls, runtime tests or repository construction. Central portfolio review, owner ratification and implementation readiness remain separate. The owner releases Wave IV design now; assume Wave III selected shapes settle, not their proof or activation.

## 1. Selected proposed evolution and non-goals

One bounded **disposable in-process agent turn** with native complete single-step generation, native tool proposals, trusted bounded execution, and a validated final answer. Same mechanisms for synthetic research (scoped reads) and scoped editing (read and version-checked edit of a private fixture). No actual external effects. Complete generation is enough for the first agent proof; LLM-D01 independently supports streaming and structured outputs. Do not select streamed tool execution, UI streaming, resumable sessions, production model binding, hosted tools, approval continuation, arbitrary code/shell, dynamic MCP connections, durable job infrastructure or actual subagents in E1. Investigate these boundaries now, implement only when justified. Native structured terminal output is a compatible later configuration via a tool-free LLM step; do not claim structured+tools behavior is proven by separate component tests. E1 proves plain text terminal output with caller-owned deterministic acceptance.

**Falsifiable milestone:** both configurations use one finite turn function and the same LLM logical-attempt policy, native message/tool interfaces, scoped effect admission, cumulative bounds and structured outcome mapping. Prove completion, soft wrap-up, hard exhaustion, invalid/unknown/excess tool batch, competing batch admission with one active operation, write conflict/denial, timeout/cancellation/cleanup, ambiguous effect and duplicate execution noninterference. Native isolated SDK fixture plus a second compatible provider model; no real supplier. Exact physical request counts; effect fixture counts separately. No production permissive authority. Keep all old contracts/history until H01; no Worker/H02 activation and no financial/C01 release. Financial policy is modeled by explicitly test-only contract-faithful outcomes; not evidence of actual transaction/charge/receipt guarantees.

## 2. Source reality and predecessors

| Owner | Exact observed evidence | Design use / retained boundary |
| --- | --- | --- |
| AGT | `packages/ai/agents/package.json` blob `efa7e20a4cc7e4f90130dab0b14faa435c88a860`; `src/index.ts` `ed01ef9fda8f3a2178eb9ef38637ee542d02e4a3`; `src/workflow.ts` `142d46ddd8d1b744b2c7246652a6b375476c6277` | Existing legacy package, root serializable contracts and Workflow-safe subpath. Preserve both workflow identities and history, no overwrite or replacement. |
| AGT | `src/loop/generate-typed.ts` `6e9bb5807288b27c4fbd497c76fbbe3f4ca08abe`; `src/policy/limits.ts` `ef208c3ff4ebc0925d75edced4bbd60b44973c3d`; `src/runtime/execute-typed.ts` `19c3608750ce84762b0db53fabe0f99dff5f0552` | Native bounded legacy recipes, sticky limits, explicit no retry, Temporal cancellation; local counters are not cross-run admission. Legacy catch can map failure to zero counts; not new effect custody. Do not reuse fixed mission vocabulary as universal interface. |
| AI | `packages/ai/models/package.json` `a81c32b6fe92fb61234c2aad3a19b2c837fea9cb`; canonical inference at baseline; canonical agent-core.md blob `b3dc3c1c49ee921852832cd4b91a02856fe4d368` | AI-D01 selected `ai@7.0.183`, `@openrouter/ai-sdk-provider@3.1.0`, provider `4.0.39`. Manifest shows dev-only adapter and SDK, no credentialed runtime. Canonical inference reports offline adapter suite landed `be0eaa01746c57a7bae7874b3e5e3e9074e578`; tests not rerun. |
| LLM | `work/designs/open/llm-execution/E1-DRAFT.md` blob `80b4267fe78085ca30c9bef4fcf20d67068ffe4f`; README `68c7e66ddaf70d4a7b7ddb48fa765d9edb9dd907` | General-purpose complete/stream, native messages, plain/structured output, one logical generation policy; H03 resolved by independent pass 04 at defended candidate `e2c486663b9851994646084d1a98e1754b3747f6`; owner ratification pending at refreshed observation. README blob `95e8322e981204a5b4dc2465a50b1030fab5bf00`; packet SOURCE-MAP `791711b7640282af4c5c0c5c874158846dc71fe1`. Tool proposals explicitly excluded. Adopt target, do not claim real tool-capable interface exists. |
| USG | Ratified `1b552d7950c25b420925881272526d07ab4543c6`, README blob `776dc4edbc03ce6463c4b8d4986ce929eed27251` | One financial task envelope, protected dispatch, settlement/recovery, no funded join yet. AGT never mints permit, computes invoice or resets money. |
| AUTHZ | Ratified `d20fd36e0352692ede07593d44452aa7c4908ff6`, README `175605f39a9f49dff70fdb1003ccdd01c030976c` | Source-free scoped domain authority, current permission per sensitive effect, no IAM package. |
| ENT | Ratified `26e18f5764376b597cae81880ed93b6fa8cc02ed`, README `657d11aa43de64c646f1617d956e49640112d63c` | Pure account eligibility only; operation grants explicitly excluded, funded binding held. |

Canonical [Agents](../../../../docs/technical/platform/agent-core.md), [inference](../../../../docs/technical/platform/inference.md), [spending](../../../../docs/technical/platform/spending-and-entitlements.md), [security](../../../../docs/technical/platform/security-and-trust-boundaries.md). Retain historical native qualification (`7da9ad3de205122207d997f3954433717cbd89d6`) as provenance, not current-HEAD runtime proof. Existing agent-core selected direction forbids a replacement universal engine. Proposed thin consumer loop is an evolution of native composition, not a reinstated mission registry. Actual package/consumer census and joint closure still required for H01, not selected here.

## 3. Shared technology baseline

| Option | Real capabilities | Fit / constraint |
| --- | --- | --- |
| Native AI SDK explicit composition | Native `ModelMessage`, `ToolSet`, typed schemas, complete/stream and explicit model objects; OpenRouter via selected V4 adapter; no new harness dependency | Best fit for existing LLM/Usage policy and direct control over when a model call or tool effect may start. Application owns a short loop and admission, not a DSL. |
| Native `ToolLoopAgent` | `generate`/`stream`, `prepareStep`, `stopWhen`, native tools, cancellation; exact pinned tool concurrency control | Excellent normal default when SDK owns loop. Not selected for strict E1: per-step callbacks are not an atomic pre-effect/physical-send guard, and auto-loop would need to call the selected logical policy on each generation, not merely wrap `doGenerate`. |
| Mastra | TypeScript Agent, model routing including OpenRouter, processors, per-step preparation, tools/approval, memory/skills/workflows | Strongest broad TS alternative. Adds runtime, processor/retry and possibly memory/store ownership; native AI SDK model compatibility alone does not prove exact V4 version or guard compatibility. Observer/reflector and retry processors can add calls. Use evidence from TOOL/CTX/SKL/CAP; do not select framework or gateway. |
| OpenAI Agents SDK JS | Agent/Runner, agents-as-tools, handoffs, sessions, streaming/cancellation, maxTurns, tool concurrency; AI SDK extension adapts non-OpenAI model | Viable cross-provider via extension, not identical native ModelMessage/ToolSet contract. Runner owns turns/retries, agents-as-tools create nested Runner. Requires demonstrable exact dispatch and shared budget integration. Avoid hosted tools/server-run actions in E1. |
| LangChain JS / Deep Agents | LangChain createAgent, middleware, tools, LangGraph state/checkpoint, Deep Agents planning, filesystem/backends, skills/subagents | Valuable patterns, particularly isolated context and on-demand skills. Adds different model/message/tool types and graph/storage lifecycle; no need for built-in filesystem or graph persistence in disposable E1. Exact OpenRouter provider and V4 bridge not established. |
| `@ai-sdk/harness` at same AI SDK tag | `1.0.195` manifest, experimental README; HarnessAgent, sandbox adapters, session lifecycle, skills, approval/result continuations | Material selective alternative because native ecosystem. Its documented example wraps Claude Code with a Vercel sandbox, not merely a generic bounded tool loop. No adoption, sandbox, hidden model routes or dependency install. CAP/SKL may examine individual primitives. |
| Temporal | Native Workflow history/replay, Activity retry/cancellation/timeouts; maintained AI SDK integration | Durable orchestration only when required. Not a second agent framework, no need to run an unused Worker. |

**Recommendation:** compose direct AI SDK through LLM/Models. Prefer ordinary `ToolLoopAgent` when a future qualified path can preserve every invariant without parallel policy. Selectively adopt maintained skills/context/tool mechanisms only if they operate on the native vocabulary without unadmitted inference, authority expansion, hidden effect or competing state. No additional framework pins, dependencies or service now. Qualitative dependency cost: native explicit adds no new third-party runtime beyond predecessors; full frameworks add their runner plus required adapter and transitive closure (not measured or installed); graph/sandbox adds more state/operational surfaces. Before any alternative selection, inspect pinned manifest, source, lockfile/size, license, security, provider compatibility, and discriminate actual starts at wire/effect boundary. No invented measured footprint.

**Version-matched proof of the automation gap:**

- [`tool-loop-agent.ts`](https://github.com/vercel/ai/blob/ai%407.0.183/packages/ai/src/agent/tool-loop-agent.ts), blob `c1cc145d2dfb36b3ae7bf913364015e57659f818`, lines 130–170, 232–275: default 20 steps; prepares options and delegates to `generateText`, not the repository logical policy.
- [`generate-text.ts`](https://github.com/vercel/ai/blob/ai%407.0.183/packages/ai/src/generate-text/generate-text.ts), blob `e3483cbd7b54f4bdfa985654166875b724bc9035`: defaults `isStepCount(1)` and retries 2 (298–302, 742–745); `toolCallConcurrency` default unlimited (196); `prepareStep` can replace model/options/messages (1097ff); parse calls using Promise.all (1361); executes valid unblocked local calls (1640–1695), before step-end/next-step check (1830ff). `executeTools` maps with concurrency (2020ff). Steering can redo interrupted attempts (2020ff); disable steering, automatic repair, provider-executed tools, approval continuation, ambient download and retries for E1. A callback seeing an error is too late to prevent already-started sibling effects. Native concurrency of 1 is useful but does not implement atomic batch admission or finance. `stopWhen` bounds loops at step boundaries, not all physical sends or side effects.
- [`execute-tool-call.ts`](https://github.com/vercel/ai/blob/ai%407.0.183/packages/ai/src/generate-text/execute-tool-call.ts), blob `c3db1a2bf5ecb9ec7ae04c6ddf3d5af5b1df1144`, 85–172: no executable tool => no effect; executable tool receives merged abort signal; failure converted to tool-error. Abort is cooperative, not proof remote effect stopped.
- [`generate-text-result.ts`](https://github.com/vercel/ai/blob/ai%407.0.183/packages/ai/src/generate-text/generate-text-result.ts), blob `2a97d850419ef3a081d3d776054b3657fd305595`: `responseMessages`, native `toolCalls`, `stoppedBy`, `finishReason`, `output` getter may throw for tool-call finish. Do not read `.output` on a proposal. [`to-response-messages.ts`](https://github.com/vercel/ai/blob/ai%407.0.183/packages/ai/src/generate-text/to-response-messages.ts), blob `7ce450010bb2d22ca7c79fd2d413fc9219826c6c`: native assistant tool-call parts and separate tool results. CTX preserves the matching history; do not invent message format.
- [`@ai-sdk/harness` README](https://github.com/vercel/ai/blob/ai%407.0.183/packages/harness/README.md) blob `ea56f59c90521c898ae43b5db1afc5b7219cac20`, [manifest](https://github.com/vercel/ai/blob/ai%407.0.183/packages/harness/package.json) `f0f96bdb9f4966dae9c15e2dc5f5f06788124fbe`, [exports](https://github.com/vercel/ai/blob/ai%407.0.183/packages/harness/src/agent/index.ts) `0a0e04603cb12d06d825b75e0cfe00f7e4627548`. No maturity or safe provider-wire claim.

Rolling official references (retrieved 2026-12-04, not version-matched qualification): [AI SDK loop control](https://ai-sdk.dev/docs/agents/loop-control), [ToolLoopAgent](https://ai-sdk.dev/docs/reference/ai-sdk-core/tool-loop-agent), [Mastra agents](https://mastra.ai/docs/agents/overview), [processors](https://mastra.ai/docs/agents/processors), [tools](https://mastra.ai/docs/agents/tools), [memory](https://mastra.ai/docs/memory/observational-memory), [OpenAI Runner](https://openai.github.io/openai-agents-js/guides/running-agents/), [AI SDK integration and retry](https://openai.github.io/openai-agents-js/extensions/ai-sdk/), [handoffs](https://openai.github.io/openai-agents-js/guides/handoffs/), [tools](https://openai.github.io/openai-agents-js/guides/tools/), [Deep Agents JS](https://docs.langchain.com/oss/javascript/deepagents/overview), [Temporal replay](https://docs.temporal.io/encyclopedia/event-history/event-history-typescript), [Activity failure](https://docs.temporal.io/encyclopedia/detecting-activity-failures). No requirement to add a framework merely for its advertised capabilities.

## 4. Identity and ownership

| Unit | Meaning and owner |
| --- | --- |
| Task / admission | Stable domain intent + approved actor/resource/purpose/revision, original absolute deadline and one Usage operation. Not a prompt or a capability grant. |
| Run | One claimed execution of admitted task. E1 admits one in-process run only; duplicate same task does not create another run. Native Temporal Run ID, if later used, is separate from application task. |
| Turn | One bounded completion operation within a task; E1 one turn/run. A thread may span many turns; never infer authority/budget from thread ID. |
| Step | One admitted logical generation within a turn; count before awaiting, independent of successful response. Stable trusted ordinal. |
| Logical attempt | LLM-owned generation attempt within step. No separate AGT retry loop. |
| Physical dispatch | AI/Usage-owned unique one-use authorized outbound effect, including attempts. No inference from SDK count or usage aggregate. |
| Tool effect | TOOL/domain-owned stable idempotency/admission identity bound to task/run/step, trusted proposal ordinal, exact bound tool version and authority for invocation accounting. Native toolCallId is untrusted correlation only; enforce uniqueness in E1. Separately, owning domain business-intent identity must be stable across regeneration, different steps and execution identities; it is not derived from call ID, step or argument hash. Synthetic editing has one pre-admitted write slot per task: same exact request facts may observe one authorized receipt; different facts conflict. Other real operations choose their own identity. |
| Child delegation (future) | Stable parent task and child allocation path; unique execution identity, never an independent authority or allowance. |

No new public universal execution DTO, DB or registry. Use existing native types in a narrow internal proposed seam. Trusted host constructs a one-use admitted execution binding, not a model/client-request DTO. E1 offline claim state is bounded to that fixture task's lifetime; no production global unbounded dedup map. Duplicate same task+same input returns in-progress or existing terminal observation, no LLM/tool starts. Different input or another run for already claimed task refuses. Terminal bytes need not be re-delivered if privacy or ownership no longer allows it; no regeneration from missing result. Cross-process/restart deduplication NOT supported; no production endpoint invokes E1. Domain/Usage actual durable claim and fences required before that integration.

## 5. Material seam to resolve centrally (not a new Wave III review)

LLM-D01 explicitly excludes native tool proposals, and its normal result validator treats nonterminal/tool-call finish differently from valid answer. AGT cannot simply call a complete-text function and interpret its errors as tool calls. **Proposed minimal extension owned by LLM/Models:** one logical complete step using native non-executable tools and native result parts, returning either a valid terminal text result (`stop`, no unresolved calls), an accepted proposal (`tool-calls`, nonempty validated native local proposals, no external tool execution), or existing refused/failed/cancelled/unknown outcomes. A proposal is a successful *generation observation*, not successful task completion and not effect authorization. LLM retains all existing limits, attempt, transport, settlement, cleanup and invalid-output rules. After an accepted proposal or handed-off output, no auto-regeneration. TOOL validates/admit/executes later; provider-side tool effects and callbacks are excluded. This extension must not weaken plain/structured or streaming E1. Keep tool schema and prepared messages within existing input/wire and privacy bounds. Native proposal inputs and responseMessages, not a new inference DTO.

If predecessor public API cannot carry a proposal, select a bounded additive change to the same policy with its owner; no AGT clone, raw credentialed model or LLM callback bypass. The exact LLM source anchor and proposed ownership extension are narrowed in §5a; actual signature and installed-source mapping must be reconciled after Wave III lands. This is a construction dependency for the joint agent path, not a reason to stop independent design work. Coordinate once with central coordinator before freeze. Tool schema-only mapping and native result pairing now match published TOOL/CTX drafts; their current candidate status is not ratification.

Illustrative native implementation **inside LLM owner only** (not an alternate AGT provider path, not yet compiled):

```ts
import { generateText, isStepCount, tool } from 'ai';
import { z } from 'zod';

const tools = {
  read: tool({
    description: 'Read an authorized fixture resource',
    inputSchema: z.strictObject({ id: z.string().min(1).max(64) }),
    outputSchema: z.strictObject({ text: z.string().max(512) }),
    // intentionally no execute or input callbacks
  }),
};
// Inside existing authorized logical-attempt/physical boundary only.
const result = await generateText({
  model: trustedNativeModel,
  messages: preparedNativeMessages,
  ...(finalOnly
    ? { toolChoice: 'none' as const }
    : { tools, toolChoice: 'auto' as const }),
  stopWhen: isStepCount(1),
  maxRetries: 0,
  maxOutputTokens: admittedOutputLimit,
  abortSignal: admittedSignal,
});
// Read result.finishReason, result.toolCalls and result.responseMessages.
// Do not access result.output on proposal. Do not start effects here.
```

Final-only step supplies no tools at all and refuses proposals. No provider tools, repair, steering, continuation, ambient provider routing or caller override. Preserve final native content and strict finish semantics. Exact compile and no-egress wire fixture at construction readiness/acceptance.

## 5a. Convergence decision: one fresh task owner, many logical steps

At `212a01eb54df46c77e1975d408297948d75617ab`, [LLM-D01-01 source map](../../../changes/open/llm-execution/llm-d01-01-native-generation-policy/SOURCE-MAP.md) plans private `packages/ai/models/src/execution/execute-generation.ts`, no public export and no runtime `ai` dependency. The proposal extension is **not** a call to the existing complete-text policy with `tool-calls` treated as an error. It also must not repeatedly invoke a fresh-open entrypoint for the same task. LLM E1 explicitly admits only the invocation owning a fresh acknowledged `opened`; readback and matching IDs never confer execution ownership. AGT's outer turn and all logical steps therefore share the single original admitted owner context. The new lane must separate that owner lifetime from per-step logical execution, reusing the existing policy, not reopen or close/reopen the financial operation. Usage remains the sole monetary authority, with unchanged T0/T1/T2 fences and closure/recovery. The existing direct E1 entry remains behaviorally unchanged.

Proposed narrow Models-owned extension, not a public API claim:

- Open/claim once at trusted owner composition. Observation-only invocations never enter the callback or access owner cleanup. The fresh owner runs bounded turn work and closes only once, after actual disposition/cleanup. Each step calls a lexical, owner-bound generation function with native `instructions`, `ModelMessage[]`, frozen schema-only `ToolSet`, step identity, original deadline and remaining shared limits. It does not expose a model, credential, permit or new operation opener. Step identity and attempt/physical ordinals are distinct and never reused by a later step. One native SDK invocation per logical attempt, `maxRetries:0`, `isStepCount(1)`; E1 proposal lane selects one logical attempt per step, no repair/automatic regeneration. This deliberately does not narrow other direct E1 modes.
- Return native accepted observations, not raw SDK result object with getters or effects. `finishReason=tool-calls` requires at least one valid local static proposal, a native assistant response group with exactly matching unique call IDs, no result/approval/provider execution, compatible settled model disposition and positively settled local generation. `finishReason=stop` requires no calls, valid bounded terminal text, same disposition and cleanup. Unexpected stop, invalid input, duplicate, raw or unsupported content, missing pairing or ambiguous settlement rejects the whole observation. No execution callback, dynamic/provider tool or generated asset is admitted. Raw output limits must be enforced before materialization/parsing by AI/LLM as appropriate; post-parse checks alone are not transport limits. No `.output` getter on proposal; no partial stream calls. Both accepted branches are new types of logical observation, never an effect grant.
- Exact extension to `execute-generation.ts` and native test fixture belongs to Models/LLM owner, not a second retry implementation in Agents. Preserve all original direct E1 outcomes, tests, stream guard and C01/H01/H02. This extension must be separately selected as a Wave IV predecessor, not slipped into the ratification-gated Wave III packet. Current private source-map plan is evidence of intended owner and shape, not an implemented interface.
- Joint proof must exercise the actual common policy with the actual AGT loop, not two permissive fakes. A clean candidate for test-only composition is Models' existing isolated native harness using a curated Node-only Agents turn entrypoint and a declared dev-only workspace edge (Models -> Agents for tests only); AGT receives the lexical owner function, so Agents does not import Models or form a reverse dependency. This may require a manifest/lockfile importer change, separately coordinated. Before freeze choose exact test entrypoint/edge after inspecting graph enforcement and CAP/CTX/TOOL/SKL placement; if disallowed use a reviewed single-owner test composition rather than deep cross-package source imports. No new public funded Models API, no app closure change, no new framework. Component-only fixtures prove local invariants, not this joint seam. Until agreed, joint construction is dependency-held; ordinary author work continues.

## 6. Turn algorithm and proposed seam vocabulary

Use one ordinary async function and small local counters, not a workflow engine. Names here describe the proposed internal seam, not existing exported symbols; do not implement a public generic facade or recreate native schemas.

```ts
// Illustrative shape for source planning after predecessor lands.
type TurnLimits = Readonly<{
  deadlineMs: number; // original absolute deadline
  maxSteps: number;
  maxToolAttempts: number;
  maxCallsPerStep: number; // fixture 2; exactly one active invocation
  maxActiveSkills: number;
  maxSkillCalls: number;
  maxSkillResourceReads: number;
  maxCumulativeInputTokens: number;
  maxCumulativeOutputTokens: number;
  maxToolInputBytes: number;
  maxToolResultBytes: number;
  maxCumulativeToolResultBytes: number;
  finalOutputTokens: number;
  finalTimeReserveMs: number;
}>;

type TurnCode =
  | 'ok' | 'invalid-admission' | 'invalid-proposal' | 'effect-denied'
  | 'duplicate-conflict' | 'step-limit' | 'tool-limit' | 'context-limit'
  | 'deadline' | 'capacity-limit' | 'generation-limit' | 'cancelled'
  | 'generation-failed' | 'generation-unresolved' | 'effect-failed'
  | 'unknown-effect' | 'invalid-answer' | 'cleanup-unconfirmed';

type TurnState = 'completed' | 'limit-reached' | 'denied' | 'failed' | 'cancelled';
type TurnOutcome = Readonly<{
  taskId: string;
  runId: string;
  turnId: string;
  status: TurnState;
  // See closed outcome mapping in §6a. Completion and observation are distinct.
  code: TurnCode;
  answer?: string; // only on accepted completion
  steps: number;
  toolAttempts: number;
  effects: Readonly<{ knownEffectIds: readonly string[]; unresolvedEffectRefs: readonly string[] }>;
  cleanup: 'settled' | 'quarantined';
  // Expense is an authoritative reference/disposition from Usage, not a balance.
}>;
// CAP supplies trusted binding + narrowed native ToolSet; TOOL owns actual
// execution bindings; CTX owns ModelMessage[] assembly/transition.
// No raw provider object, arbitrary executor, or financial permit in agent input.
```

1. Claim the admitted task exactly once; verify binding, bounds and signal. E1 task/run/turn stable trusted identities and one terminal outcome. Validate finite safe integers, nonnegative deadlines/reserves and positive permitted work; no model-controlled limits. Check current relevant rights at owner boundary. Invalid/missing authority refuses without model or tool dispatch.
2. Before each step derive remaining time, step/attempt capacity and token/input/result allowance. `steps++` before await; pass original deadline and remaining shared allowance into LLM, not a new budget. Count cumulative retransmission, retry cost, output/reasoning and actual physical calls through predecessor accounting; unknown actual usage must not become zero. Do not let context compression or future paid tool internally bypass the same envelope.
3. CTX prepares bounded native messages, CAP's admitted tool map may be narrowed by SKL/step phase, never widened. Call LLM's single-step policy with no executable tools, one SDK step, native message/schema values. No additional AGT generation retries. LLM settles known/unknown outcomes and supplies accepted native response; fail sticky for refusal, error, nonterminal length/content-filter, unknown or incomplete output. Unknown expense stops further paid work even if text looks valid.
4. If valid terminal stop without proposals: apply consumer predicate and current disclosure/business acceptance; completion only if valid answer and no unresolved effect/financial disposition or unowned cleanup. Invalid terminal output is failure unless predecessor already performed permitted same-step repair; no surprise AGT retry. Success does not imply publication, rollback or any further domain mutation.
5. If accepted proposals: first preflight whole bounded batch (allowed exact names/version, native ids unique within run, strict validated input, no provider execution, byte bounds, count, no unexpected or unfinished native parts). Reject entire malformed/over-limit batch before any tool starts. Reserve total proposed attempt slots synchronously before any await (including later refused attempts; no refund that enables looping); hard cap proposals and bytes as well. TOOL still performs individual current scope/legal-state/idempotency checks at effect boundary. Preflight isn't authorization. Recheck deadline/cancellation before every start. Each accepted proposal has exact stable effect identity and original task scope. Unknown/invalid effect or denied attempt stops scheduling further effects; the one already started invocation is awaited or quarantined, not rolled back or silently retried.
6. **Serial execution is selected for E1**, including reads. Whole-batch prevalidation and reserve happen synchronously before the first await. One current owner, one active invocation per task, no queued concurrent phase and no overlapping read scheduler. TOOL invokes in proposal order, checks current scope at each operation and returns a bounded projection plus private disposition. Reject competing phase entry without modifying owner state; stop on first failure, unknown, cancellation or deadline. A batch is not a transaction: a previously committed effect remains committed. CTX commits one complete assistant/tool-result group only after all proposals settle successfully; no next generation after incomplete group or sticky failure. Domain optimistic revision/idempotency remains independent. Retain private effect disposition before output validation, and do not infer zero effects from malformed output. Parallel attempt/admission races remain selected proof; simultaneous effects are deferred.
7. On soft limit (remaining model steps, tool slots, tokens or time), reserve one final step and final output/time capacity from the *same* admitted allowance. Before exploration, withhold the final step and final token/time reserve; admit exploration only against the nonreserved residual, including worst-case cumulative retransmitted input and generation/repair capacity through LLM. The final request must still fit the actual remaining input window and cumulative input allowance. Stop offering tools, instruct concise wrap-up of known work and explicit incompleteness, not fabricate success. Final attempt only if no sticky fault, no unresolved effect, fresh current authority, LLM/Usage admission and enough actual remaining resources. Money reserve remains Usage authority: soft planning cannot create a paid permit or split a second allowance. If cap/deadline/financial admission already exhausted, return limit reached with no model call. No automatic wrap-up call for unknown effect/expense or denial.
8. Abort cascades to LLM/TOOL and prevents new starts. Wait for bounded positive local cleanup proof; if unavailable quarantine occupied resources and return explicit unresolved disposition, do not reuse slot or assume remote cancel. Deadline bounds user-visible work, not necessarily supplier settlement/recovery lifetime. Cancel after committed mutation returns cancellation plus known effect; no claim undo. Completion/cancel race: accept completion only at trusted terminal transition before observed abort/deadline; subsequent abort cannot erase known commit. Release only confirmed local resources. Native errors remain diagnostic; sanitize terminal result. No detached promise or automatic replacement run.

**Soft/hard example (fixture illustration, not product defaults):** 4 logical steps, 4 tool attempts, max 2 proposals per step, 1 reserved final step, one active tool invocation. Actual skill calls consume the same four slots. Steps 1–3 can explore only while actual budgets permit. Before step 4, remove tools and attempt final generation only with remaining time and authorized financial/token capacity. If any step emits three calls, refuse the entire batch before any effect (do not execute two and conceal the third). A terminal answer may arrive before soft stop. If final phase proposes any tool, refuse without effect. Counters do not reset on retries, tool failure, or final phase.

**Outcome priority:** retain independent known/unresolved effects and Usage disposition regardless of public status. Cancellation/expired deadline blocks success and further work; sticky permission denial, hard bound, infrastructure/model failure or ambiguous settlement cannot be overwritten by later text. Use the closed proposed status/code mapping in §6a; exact interface names are reconciled centrally. Unknown effect/cleanup has priority for recovery routing irrespective of user status. Keep `completed` for valid normal stop and settled local lifecycle only; distinguish known partial effects on failure from no effects.

## 6a. Exact E1 execution decisions and synthetic profile

The same run function supports both environments. These are bounded fixture limits, not product defaults or provider-authorized prices. Lower owner/context/route caps always win; no limit is replenished. Choose one admitted task/run/turn; one in-process owner invocation, one active operation across generation and tool execution. Competing same-task invocations return authorized observations only; their own cancel does not cancel the fresh owner. No queue, waiting ownership transfer, takeover or process-restart recovery. A quarantined task remains occupied until explicit owner proof/recovery; never discard an occupied slot for a replacement. Fixture host admits at most two concurrent turns, one per task, including quarantined ones; total model and effect resource guards remain independently applicable. Bound retained task observations to fixture custody; do not build a global runtime dedup service.

| Limit | Shared E1 fixture |
| --- | --- |
| Logical generation steps | 4 maximum, one reserved final-only step; one logical attempt/step in proposal lane |
| Native proposals | 2 per step; 4 total attempted tool/host activation calls per turn; reserve entire accepted batch before awaits |
| Active local effects | 1 per task; no overlapping reads, writes or skill activations |
| Tool input/output | 1 KiB encoded arguments/call; 4 KiB encoded result/call; 8 KiB cumulative projected results; bounded owner query/materialization before projection |
| Skill activation | max 2 active unique refs (pending counts), 4 resource reads and 4 skill-related attempts, all within the four shared attempts; host pin consumes one attempt, same activation path |
| Time | absolute original admitted deadline, monotonic derived remaining time, final phase reserves time; synthetic operation window at most 2 s within remaining allowance, not a new task clock |
| Generation/context | consume LLM/CTX admitted bytes, estimated and actual route-specific token limits and physical caps; illustrative final output reserve 128 tokens and 1 s from original turn deadline, not guaranteed final dispatch. Use finite positive fixture input/output limits based on actual qualified native test payloads at packet readiness. No token estimate is treated as settled usage. |

The skill parser's larger artifact/file ceilings are not transport allowance. Pick small shared skill fixtures whose encoded projected body and resource fit 4 KiB per call and 8 KiB cumulative with wrapper overhead; otherwise reject whole disclosure. Host pin charges projected context bytes too. Skill loading is a local effect, not another agent run. Use the same frozen descriptor/binding snapshot; `load_skill`/`read_skill_resource` are fixed trusted system tools in the eligible map, not discoverable from arbitrary skill instructions. Names/version rules follow TOOL/CAP; reconcile fixed skill tool naming centrally (no arbitrary aliases). Skill activation in a multi-call batch is not allowed to make a previously inadmissible resource read or newly visible tool valid in that batch. Preflight same-batch dependencies against the frozen pre-step state; reject the whole batch if dependent on a not-yet-active skill. For simplicity load one skill in a singleton batch; a model can request its resources on the next step. Reserve pending ref before asynchronous work; commit active identity only when CTX commits the exact full contribution to owned assembly. If CTX rejects, no active state or next send. Repeated already-visible same ref may return a bounded success acknowledgment, counts attempted call, no second body. No general recoverable model-visible errors in E1: invalid, unavailable, pending, denied or unknown outcomes stop affected turn; diagnostics sanitized, never feed errors back for autonomous correction. Already-loaded is a known successful no-op, not an error. Skills cannot expand tool authority, and pre-step visibility does not override fresh per-effect checks.

**Closed outcome categories:** `completed` with `ok` and accepted answer; `denied` with `invalid-admission`, `invalid-proposal`, `effect-denied`, `duplicate-conflict`; `limit-reached` with `step-limit`, `tool-limit`, `context-limit`, `deadline`, `capacity-limit`, `generation-limit`; `cancelled` with `cancelled`; `failed` with `generation-failed`, `generation-unresolved`, `effect-failed`, `unknown-effect`, `invalid-answer`, `cleanup-unconfirmed`. Distinct observation result `in-progress | terminal-observed | result-unavailable | conflict`, never an owner outcome or authority. Keep known committed effect identities/dispositions and unknown recovery refs independently of user-facing result, rather than flattening known+unknown effects into one flag. Keep original finance disposition reference independently; no new balance. Select public reason at first sticky stop; if concurrent fault at boundary check cancellation/deadline before any new admission, retain original fault and later cleanup/recovery facts privately. Completion requires no unresolved effect or finance, no pending contribution and positive cleanup, current disclosure acceptance, and completion observed before abort/deadline. An already committed effect remains known after cancellation. No compensation, retry or new final answer on uncertainty. Finite codes are this fixture's proposal, not product HTTP API.

Representative turn composition, deliberately design specimen, not installed or compiled API:

```ts
// Only the freshly admitted owner may enter; duplicates are observations.
// generateStep is a lexical Models/LLM policy binding from §5a, not raw SDK.
for (let step = 0; step < limits.maxSteps; step++) {
  const phase = reserveNextStep(owner, limits); // original shared counters
  if (!phase.ok) return stop(phase.reason);
  const context = assembleStep(owner.context, phase); // CTX native messages
  const observed = await generateStep(context, phase); // same owner, no retries here
  if (observed.kind === 'answer') return acceptTerminal(observed, owner);
  if (observed.kind !== 'proposals' || phase.finalOnly) return stopFrom(observed);
  const batch = reserveValidatedBatch(owner, observed); // all-or-none preflight
  if (!batch.ok) return stop(batch.reason);
  for (const call of batch.calls) {
    checkCurrentOwnerDeadlineAndAbort(owner);
    const result = await invokeBoundTool(call, owner.signal); // TOOL + owning operation
    retainPrivateDisposition(owner, result);
    if (result.kind !== 'projected-success') return stopFrom(result);
    collectBoundedNativeResult(batch, result);
  }
  commitNativeGroup(owner, observed, batch); // CTX; no partial history commit
}
return stop('step-limit');
// Actual owner-only finally must settle/quarantine; errors and abort map to
// the closed outcome categories, no success returned before owner closure.
```

This is ordinary sequential TypeScript. `reserveNextStep` derives explore vs final-only before counting a step; hard time or quantity exhaustion returns without a send. Final-only removes all tools and reserves capacity against the original shared task; no guarantee final dispatch is permitted. SDK tool messages preserve matching IDs; CTX constructs `role:'tool'`, `type:'tool-result'`, exact call/name, bounded native output (JSON for closed JSON schemas). One accepted native assistant group plus one complete ordered tool group, no duplicate reconstruction or provider-executed results. Validate next payload against current authoritative route/context/permission before model send. CTX optional completed-turn history is a consumer input; a later independently admitted task/turn never resets the old task's allowance and does not inherit its authority.

## 7. Worked timelines and proof cases

| Case | Expected event sequence and discriminating evidence |
| --- | --- |
| Research | claim → logical step 1 proposals read A/B → batch reserve two → serial read admission → ordered result pair → step 2 normal stop → accepted answer; exact 2 fixture model requests, 2 reads. |
| Editing | same runner → read revision r1 → model proposes scoped edit with expected r1 → owner current auth+revision+idempotency commit → bounded receipt → final answer; only fixture record changed, exact expected revision and effect id. No business publication. |
| Parallel cap/invalid batch | two allowed + third excess or unknown, malformed, duplicate id: no tool starts, no later generation, exact counts. Also two competing batch entries against one owner, one active invocation, duplicate cancellation noninterference, cancellation before second invocation; no leaked work. |
| Revocation | valid proposal → permission revoked before effect owner cutoff → deny/no write, no new model step. Model-visible tool name or prior read is not authorization. |
| Competing edit | two fixture writers with same revision; owner allows at most one known commit. Runner never retries stale edit with new revision implicitly. |
| Unknown write | start → simulated commit/ack loss → unknown outcome + recovery reference, stop; no effect replay, no fresh model call, no automatic compensation. Later exact owner readback is separate. |
| Duplicate | same admitted task and same input invoked concurrently → single claim, other in-progress/terminal; mismatched input or new run refuses. Terminal duplicate no new request/effect. Crash/restart outside E1. |
| Soft stop | reserved final-only generation may produce truthful bounded partial answer accepted only by consumer policy; hard step/deadline/token/expense exhaustion yields limit without extra model request. |
| Failure | invalid model output, unexpected stop, LLM unknown expense, TOOL error/result too large, or missing result after commit => sticky stop, accurate effect disposition; no further generation. |
| Cancellation | abort before generation, mid-generation, between proposal/admission, while reads in flight, after known commit, before completion; no further starts, bounded cleanup/quarantine, no fabricated rollback. |
| Native integration | real isolated SDK/OpenRouter fixture with tool proposal and native result replay; no SDK local execute, no hidden retry, no provider tool/download, no egress. Count HTTP fixture posts + physical request admission observations, not callbacks. Second independent V4-compatible model fixture demonstrates provider-neutral policy, not second supplier qualification. |

Native tests should validate exact message pairing and native finish classification, bounded messages/results, whole-batch preflight and original shared task/deadline through all steps. Tests must intentionally exercise invalid/missing/unknown outcomes, not use an allow-all effect callback. Unit tests for local counters and terminal mapping; native fixture for wire/SDK shapes; joint TOOL/CTX/CAP/SKL/LLM integration only after actual contracts are available. All tests provider-free, no credentials. No tests run for this design.

## 8. Delegation and durability investigation (not selected construction)

**Agents as tools** is natural for isolated short research: parent retains task ownership and calls one approved child capability. Child context isolated and bounded; parent receives bounded result, not private reasoning or raw credentials. **Handoff** transfers active agent role within same task, not actor/payer/resource authority. E1 excludes both to avoid speculative orchestration. Future delegation must reserve child steps/tools/parallel slots/token and monetary capacity from existing parent allowance atomically before starting; no recursion by default, bounded depth/fan-out, child deadline no later than parent. Return unused capacity only after positively settled child, never restore spent/unknown exposure; Usage remains sole monetary authority. Parent cancellation propagates, child cannot independently outlive scope unless explicitly admitted durable task with its own owner-defined operation and budget, not disguised reset. No built-in nested runner, arbitrary agent lookup or spawned authority. Child results are untrusted proposals. Use native agents-as-tools patterns only after these invariants proven; do not create subagent scheduler.

**Disposable vs durable:** UI request may be disposable if cancellation/loss is acceptable and no external uncertain effect escapes ownership; scheduled/event-triggered work is not automatically durable just because of trigger. Actual long-running or externally important job may need durable state. Choose native Temporal Workflow/Activity for real requirement (restart, multi-stage delay, external callback); not an in-memory replay protocol. Workflow owns deterministic scheduling, stable task/step identities, timers and compact references. Activities call existing LLM/TOOL owners with original authority and stable effect id. Replayed history does not rerun completed Activities, but a crash after remote commit before Activity acknowledgment is ambiguous; use existing durable custody/readback, not native retry as exactly-once. Initially `maximumAttempts:1` for paid or mutable activities unless safe idempotency/readback proven; native schedule-to-close includes retries, per-attempt start-to-close and heartbeat/cancellation where needed. No SQL/provider/Node client in Workflow closure, no secrets or unbounded private message bytes in history. Cancel/wait for appropriate Activity cleanup; timeout is not remote proof. Workflow ID reuse/retention is not permanent task dedup. Continue-as-new/replacement run cannot reset original task deadline, envelope, counters or grant. Preserve existing `agent-core-e1-*`/typed mission identities and exact historical receipts; no new Workflow, plugin, Worker role or activation. H02 requires exact deterministic bundle, real namespace/queue ownership, Run handle and replay/duplicate/cancellation evidence; C01 for paid, H01 for old custody retirement.

## 9. Adjacent ownership offers and proposed source shape

| Owner | Shared seam offer (not accepted counterpart contract) |
| --- | --- |
| TOOL-D01 | Native schema-only ToolSet for generation (no execute/callback/provider effects), trusted binding separately resolves same admitted name/version, effect preflight and per-operation current authorization, idempotency and classified outcome; AGT bounds scheduling/attempts, TOOL owns execution and receipt. |
| CTX-D01 | Trusted prepared `ModelMessage[]`, step-specific instruction/tool visibility, native `responseMessages` + matching ToolModelMessage results, bounded authorized projection; private binding never becomes message, no unpaired call passed to model. |
| SKL-D01 | Portable procedures loaded from admitted composition, may narrow visible tools/context; activation is not a permission grant and counts bounded work. No script execution in E1. |
| CAP-D01 | Ordinary TS trusted binding selects native tools, context contributors, procedures, model policy; stable version, duplicate/conflict refusal, no runtime untrusted overrides. No registry or Code Mode for E1. |
| LLM/AI/Usage | One logical proposal or terminal observation extension described in §5; exact provider dispatch authority and receipt not AGT. Original task envelope and deadline, no additional provider path. |

Proposed source target (no code or package activated): existing `packages/ai/agents/src/turn/execute-turn.ts` (ordinary async loop, local admission and outcome), with `turn/limits.ts` only for actual shared limit logic. CTX uses `src/context/assemble-model-context.ts` and `message-window.ts`, TOOL and SKL keep their own bounded fixtures and chosen feature-local implementation; coordinate shared fixture custody centrally. Existing provider-free Agents unit discovery (`node --test test/unit/*.test.mjs` against compiled dist) remains; native wire fixture stays with Models/LLM. Prefer curated internal/offline integration route, not deep cross-package imports or a new production dependency. §5a records the specific unresolved import seam. Preserve `src/index.ts` existing root exports and `src/workflow.ts` closure; no Node import in legacy Workflow path. No new workspace, app, dependency family or service. If a separate existing-owner Node export is required, use curated subpath after architecture/manifest review. No proposed export symbol claimed present. Confirm actual package dependency direction, pinned interfaces and native TypeScript compile before freeze/readiness. The 5 Wave IV Designs do not imply five packages. Prefer co-located ordinary functions instead of a common registry or invented agent protocol. Actual canonical promotion only after ratification.

## 9a. Published counterpart evidence and central convergence receipt

Observed at `212a01eb54df46c77e1975d408297948d75617ab` (all author proposals, not accepted or compiled):

| Dossier | Exact draft blob | Disposition in AGT |
| --- | --- | --- |
| [TOOL](../agent-tools/E1-DRAFT.md) | `cf118c1d402bfadad122f37e11b8d8937090dce0` | Adopt serial invocation, batch max 2 and cumulative attempts 4, explicit no-execute native maps and separate private bindings, no recoverable model-visible errors. Domain stable effect slot independent of step/call ID. |
| [SKL](../agent-skills/E1-DRAFT.md) | `867458aca44f155433feda10bd18ea8ee4993690` | Adopt turn-local pending/active reservation, exact immutable skill ref, narrower runtime bytes, same attempts for host pin/load/read; singleton activation and whole-group CTX commit. Its executable tool specimen belongs only in bound map, not model-facing map. |
| [CTX](../agent-context/E1-DRAFT.md) | `5c3fd2f8491c5054b7771eb58c46776faf7fc34e` | Adopt native instructions/messages, whole complete-turn retention only if requested, complete paired assistant/tool group, no compaction in active turn. Reject rather than truncate required content. |
| CAP | [backlog at observation](https://github.com/DenisSkulovic/offscreen-rpg/blob/212a01eb54df46c77e1975d408297948d75617ab/work/designs/backlog/agent-capabilities/README.md) at observation `6fc0e4b2e19fa89e4536ca79cdad2e7fa96f26de`; open path absent | Await ordinary published draft; offer fixed eligible composition, frozen step map, no new authority or execution mechanism. Historical path may move at launch. |

Central decision requested at normal shared freeze: (1) accept common native explicit SDK recommendation, no full framework adoption; (2) select Models-owned additive §5a proposal lane, with one fresh owner across all steps; (3) select one shared joint fixture route and exact authority/placement/type names, including SKL fixed tool names, two synthetic toolsets, small portable skills and CTX native history. No other material contradiction identified in the observed drafts. No request for bilateral designer signoff. CAP publication and actual Wave III source refresh remain normal dependency checkpoints; no invented acceptance. Source packet creation remains after central freeze, independent portfolio defense and owner ratification. Preserve C01/H01/H02, LLM-IR-H02, G-AUTHZ-01–04, ENT and Usage obligations; no legacy migration, provider calls or actual effects.

## 10. Decision frontier / bounded construction planning

**Now:** publish this active dossier as an early shared recommendation; no formal freeze yet. Read adjacent published drafts at natural checkpoints, not force bilateral review. At refreshed observation TOOL, SKL and CTX have published open drafts; CAP remains backlog at that exact revision. Record the observed draft blobs in §9a and refresh CAP once published, before central convergence. No decision from this draft binds them. Submit the selected design and §5a owner-bound extension to central convergence, refresh CAP and exact predecessor implementation when available, and confirm the joint native fixture import route before construction readiness. Do not start a bilateral re-review cycle. Alternatives' full dependency/license/security closure and exact compatibility are unmeasured; mandatory before adopting any full harness, not a reason to install one now. Need full applicable instruction/knowledge and source/test census before formal freeze; this checkpoint is not a formal defense or readiness verdict.

**Proposed construction sequence, not a commissioned packet:** (1) LLM/Models narrow proposal support + native wire/no-egress positive/negative proof; (2) TOOL/CTX/CAP contracts settle sufficiently for shared fixture and native tool pairing; (3) bounded AGT turn loop and closed outcomes in existing owner; (4) joint offline synthetic research/editing proof with real selected policy, duplicate and limit/cancel/unknown effect cases. Preserve separate financial/native/durable activation gates. Exact path/function anchors and test commands after selected source exists; no paid-agent delegation to invent missing architecture. If any safety invariant cannot be proved by native composition, stop affected construction and raise exact contradiction centrally. No independent review request through owner now.

**Future change tests:** 100 tools should be CAP discovery, not new turn engine; image/audio non-tool generation remains Models capability and Usage custody; long threads remain CTX, not compulsory memory; a scheduled task uses same admitted turn if disposable; concurrent agents share task limits only with real admitted allocation; real editing may involve versioned domain state and publication independent from answer. Later scopes: structured agent terminal output, streaming proposals (do not execute on partial chunks), durable execution, delegation, approval continuation, MCP/Code Mode and real domain integrations. No speculative packets or persistence. This is a bounded first draft, not a promise of full generic production parity.
