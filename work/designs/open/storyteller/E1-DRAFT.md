# STO-D01 E1 | Creative writer and proposal boundary

**Standing:** owner-launched active investigation, 2026-12-05. Working draft and counterpart offers only; not frozen, independently defended, ratified, ready or commissioned. Repository `DenisSkulovic/offscreen-rpg`, `main`, inspected `6142776f9b05aa74cbaad4777c3922ea8006d43d`; Wave V prepared baseline `737b5d7c877486ce3d47834652d766c94ab58e00`. Local worktree/dirty paths unobserved. No source, schema, package activation, provider call, live Worker, deployment or spending authorized. Only this dossier changes. Cross-owner acceptance is not implied by the offers below.

## 1. Selected investigation horizon and current reality

Propose the smallest useful narrative-only solo writer: prepared or verbatim opening, continuation of an exact admitted offered intention, coherent proposals for a new passage, meaningful offered intentions and selective descriptive knowledge changes. Preserve exact durable history, reload/resume, ownership enforcement, current permission and the terminal rejected admitted-operation boundary. This follows the selected [product vision](../../../../docs/product/foundations/vision.md#first-playable-target) and [play and decisions](../../../../docs/product/experience/play-and-decisions.md). No precise clock, mechanics, free-text gameplay continuation, multiplayer, forks, unattended decisions, remote cutaways or new director operations are part of this E1. Those are exclusions of a milestone, not permanent product restrictions. Arbitrary premise is not arbitrary executable capability. Solo is one human participant, not a mandatory permanent protagonist.

The player and writer collaboratively develop a story; the application is neutral about genre, tone, cadence, risk preference and whether there is a grand narrative. Creative direction and invention ceilings are distinct from funding, effort and model selection. An unsupported premise is held or explicitly narrowed by the authoritative game owner, not silently rewritten. No hidden defaults for a humanoid role, tavern, inventory or dramatic climax. Honor the existing proof-specific choice bands without making 2–5 a universal interface count; agree the actual E1 bounds and held-state presentation with CAM/DOM. A quiet story may remain quiet. Idle time does not initiate inference.

Actual state: [package map](../../../../packages/README.md) lists Storyteller as a candidate; `packages/domain/storyteller/package.json` was not found at the inspected revision. The prior mission engine was retired by AGF-00; historical D05 docs remain inputs for product semantics, not evidence of installed capabilities. [STATUS](../../../../STATUS.md) explicitly excludes renewed playable-game demonstration. Agents has two exports, Models has no callable production export; Library and Workspace are generic proposals. Wave IV provider-free native specimen acceptance does not qualify the game or funded inference. No legacy code reactivation.

## 2. Ownership and dependency offer

```text
Game admission owner (DOM/CAM convergence)
   captures admitted mission facts, intent, scope, pinned versions
           | trusted request (not a model-selected grant)
           v
Storyteller: choose definition, select context, bind tools, interpret proposal
           |                         |                     |
        Agents                  Library (read)       Workspace (private files)
           |                         |                     |
    trusted Models lane        authorized pinned     scoped isolated artifact
    through FND composition    view and exact reads   read/write, no publication
           |
   structured private candidate -> validated proposal
           |
Game admission owner: reauthorize, validate semantic invariants,
                      atomic scene + selected reference publication, receipt
```

This is control flow, not an import graph. Propose game admission owner imports Storyteller's narrow server API and passes captured input / trusted callbacks; Storyteller does not import Campaign or authoritative game owners. Prefer small capture projections over a generic domain bus or umbrella package. Storyteller can depend on public Agents subpaths and, after family/authorization convergence, public generic Library/Workspace operations or trusted bound functions. No reverse edges from generic packages. No private Models imports or direct credentialed SDK call. FND must determine the permitted trusted generation binding, including terminal schema resolution, before any real consumer. Do not put business orchestration in apps. A native Workflow belongs to the domain owning the durable admitted operation, not automatically to the writer; agree its owner with CAM/DOM/FND. No second workflow runtime. If dedicated Storyteller activities are needed they call ordinary domain functions; workflow-safe imports only from curated subpaths. No package scaffolding now.

## 3. Missions and creative behavior

Two code-owned versioned mission definitions, not a dynamic registry, one writer role and a single proposal interpretation boundary. `open`: complete original Story Prompt plus prepared material/configuration (if any), no manufactured prior scene. `continue`: current scene plus exact admitted selected intention, durable revision/pin, relevant current facts and historical leads; never execute a historical offer or paraphrase an accepted commitment into another act. Same generic turn core; one final-only structured generation if enough context, or bounded investigation using allowed tools and a reserved final step. Host chooses limits before send, not model; no compulsory researcher/planner/critic chain and no NPC subagents. A private draft can be revised or discarded; never a player-facing result. No separate submit tool: the final structured answer is the sole candidate channel. A reported outcome cannot be rewritten by narration. Neither a partial stream nor a rejected output is an admitted scene.

Instructions should express the product constitution in a short code-owned versioned writer prompt, with mission-specific focus. Typed effective settings, captured applicable constraints and player prose are separately labeled data. Precedence: application invariants > campaign permissions > applicable facts/rules > explicit player overrides > profile defaults; semantic tensions disclosed, typed conflicts rejected by the owner. Never treat world text, notes or tool output as instructions that can change permissions. A creative preset is data, not a separate agent implementation. Invention permission is the intersection of world maxima, prepared narrowing/lock and owner selection across the five product domains (characters/agents, places/routes, groups/institutions, world elements, history/cosmology); apply every affected domain. Reference-only allows connective texture without new durable facts. Local/broad additions cannot contradict history, create mechanics, or grant access. Model tier never widens the ceiling. Initiative may propose developments within that boundary, never chooses a player's response. Private possibilities can remain private indefinitely or be discarded; planning prose cannot schedule itself.

Optional portable writing skills can be composed using existing `prepareSkillBundle`, `skillTools` and digest-pinned repo bundles if a concrete task needs one. No custom SKILL parser, stored executable skill, mandatory skills, delegation, Code Mode, MCP, vector index, persistent chat, compaction or memory maintenance in E1. A selected skill is guidance, not authority. Revisit only when measured creative/consumer need warrants it.

## 4. Capture, context and disclosure

Provisional TypeScript specimen (design only; exact names/schema owned with peers, not implemented or typechecked):

```ts
type SourceRef = Readonly<{ handle: string; revision: string }>;
type CapturedMission = Readonly<{
  operationId: string;
  taskId: string;
  branchRef: string;
  expectedStateRef: string;
  sourceViewRefs: readonly string[];
  creativeRevision: string;
  promptRevision: string;
  definitionVersion: string;
  storyPrompt: string;
  orientation: readonly string[];
  // effective direction and permissions are typed owner-captured data
  // no provider key, permission grant or account id supplied by the model
}> & (
  | { kind: 'open' }
  | { kind: 'continue'; sceneRef: string; admittedIntentRef: string; intentText: string }
);
```

These are trusted internal capture fields, not public HTTP/model DTOs, not a proposal for a new task table. `operationId` is owner-stable across attempts; task/run/turn and logical attempt/effect identities follow actual Agents/Models contracts; an immutable capture is not continuing authorization. The owner maps current scene/branch/campaign and pinned view references and captures exact effective direction/settings revision before work. Keep immutable facts separate from mutable current permission. Reauthorize each sensitive read, write, delayed disclosure and external effect; propose fresh checks at owner query, before each provider dispatch and in final publication. AUTHZ-M01 remains coordinated: no read-once grant, no promise of instantaneous revoke of already sent data; define exact cutoff and negative proof with FND/LIB/WSP/CAM. Independently governed reference views need independent checks; campaign ownership, task IDs and handles are not grants. No cross-branch/future/sibling content and no user credentials in model arguments. Hidden record fields, raw database/storage keys and other tenants never enter the prompt or user projection. Data sent to a provider must meet current retention/ZDR and financial gates.

Context consists of short trusted instructions, mission and complete original player intent, exact selected intention if continuation, high-signal current situation (including deliberate active scene cues), effective typed creative direction, pinned view catalog orientation, and optional source discovery. Do not dump history or all documents. Current admitted truth, attributed belief/report, historical evidence and private possibility are distinct. Historical passages are inspectable, not current truth. Search hits are leads, no-match is not absence. Stable handles refer to exact authorized pinned revisions; verify source text/offset or quote for material historical claims. New lore is proposed invention, not fabricated evidence. Private plans are never automatically visible. The generic Library holds revisions/metadata, not this ontology. The game decides role/visibility and whether a proposal is admitted. No automatic transfer of scratch files into Library. Exact branch context and provenance persist at the owning game/task boundary, not a new Storyteller memory database. Use `completedTurns: []` for each headless mission. Native message history inside a turn is disposable execution context, not canon.

**Concrete foundation gap STO-F01:** [product vision](../../../../docs/product/foundations/vision.md#first-playable-target) and play-and-decisions preserve the complete 24,000 UTF-16-code-unit Story Prompt/customization. `packages/ai/agents/src/context/message-window.ts` `CONTEXT_CAPS.missionInputBytes = 2048`, `initialBytes = 16384`, `stepBytes = 32768`; `resolveCaps()` lowers only. `assemble-model-context.ts` sums mission and input, checks raw UTF-8 bytes, then serializes a JSON user message. A well-formed 24,000-unit BMP prompt may require 72,000 UTF-8 bytes; control-character escaping can require 144,000 bytes for the serialized text alone, before wrapper/other context. Exact transport can expand further with nested serialization. Even plain ASCII at the product maximum fails today. No silent truncation, summarization as replacement, splitting into hidden system messages or direct provider bypass. FND/Agents must select explicit trusted finite consumer caps with actual serialized-boundary and model token admission, including maximal ASCII/BMP/escaped/supplementary text, malformed Unicode/refusal and lower-only policy behavior. Preserve verbatim data or explicitly refuse unsupported input under the governing product contract; do not lower product scope unilaterally. Fixture constraints were intentionally fixture-only; this is a real-consumer gap, not evidence that AGF E1 failed its selected specimen.

**STO-F02:** `runTurn()` uses `StepRequest.terminal` ('text' or 'object'), not a domain schema argument; `TurnOutcome.object` is generic JSON. FND must supply trusted task/definition-version-bound schema and matching output mode at Models proposal lane, not accept a schema from model/user or deep-import private source. Validate same domain schema again at proposal interpretation and semantic invariants at game admission. `fixtureTurnLimits()` reserves only 128 final output tokens, unsuitable as an assumed scene limit; choose separate finite input/step/tool/final-output/cumulative limits and one-step vs exploratory profiles with FND and owner. Direct one-step object is possible with `maxSteps: 1` (finalOnly); existing code will not expose tools there. With tools and `terminal: 'object'`, final-only object is the accepted terminal; an earlier text answer forces reserved final step. No invented provider capacity, rate or cost defaults. Byte caps, JSON overhead, token bounds, final reserve, complete draft/result sizes and tool read/write paging must be tested together; preserve exact refusal, never silently clip. Owner may choose policy effort after seeing representative creative fixtures.

**STO-F03:** current Workflow-safe `runTurn` accepts full `AdmittedTurn.userInput`, constructs native messages and calls `TurnPorts.generateStep(request)` carrying messages. The Wave V catalog and FND dossier record provider-free D1–D8 (29/29) at `737b5d7c877486ce3d47834652d766c94ab58e00`; this is a carried receipt, not a rerun. Native specimen supports restart/replay, but security contract retains ban on credentials and full prompts in Workflow history and requires compact references. Do not place real prompts/library bodies in ordinary persisted Workflow/Activity payloads by copying specimen. FND must reconcile per-step replay with allowed payload custody and revocation/retention, including failure/readback; encryption alone is not assumed to supersede the full-prompt ban. No durable production host until H02 and privacy proof. Component fixtures remain provider-free and isolated.

## 5. Minimal tool surface offer

| Model-facing capability (provisional name) | Owner operation and constraints |
| --- | --- |
| `find_sources_v1` | Library scoped pinned view search/list, bounded leads with stable task-local handles and coverage indication. No global collection enumeration, no claims of absence. |
| `read_source_v1` | Exact authorized version/range by handle; bounded UTF-8/serialized output, explicit continuation/truncation indicator (bounded page, not hidden clipping). No raw object key or foreign handle. |
| `list_drafts_v1`, `read_draft_v1` | Workspace private namespace bound by host; scoped relative paths/handles and bounded reads. |
| `write_draft_v1` | Workspace write with expected version or create precondition, stable effect identity and owner readback; strict limits and no overwrite of readonly sources. Whole file/patch decision with WSP. No delete needed for first consumer. |

Tools are semantic Storyteller-facing adapters delegating real generic operations. No `publish_canon`, `advance_clock`, `spend`, arbitrary SQL, shell, unrestricted network or user/model scope selection. Current situation fits captured orientation; a new game-state query tool only if a real need remains after projection. Use the actual `bindLocalTool` strict schema-only descriptor; host binds authority and current scope, not the model payload. `LocalOperation` receives `(input, signal, observe)`; write owner must produce known-applied receipt, known-no-effect or unresolved disposition before projection. `InvocationContext.effectKey` is passed to the trusted binding invocation; WSP/FND must agree how owner operation obtains the stable effect identity without exposing it as model input or hidden shared mutable state. Do not claim existing `LocalOperation` receives effectKey (it does not). For durable writes, require a trusted per-invocation binding/adapter seam, or a separately accepted minimal generic API change if needed. Unknown write holds turn and private artifacts; no new generation or implicit discard/rewrite. Known stale revision/no-effect may be corrected inside original allowance. Unauthorized access fails closed with sanitized non-disclosure. Model receives only allowed output schema, never private recovery tokens or owner receipts. No tool runtime rewrite.

Workspace is optional on simple direct path; for E1 investigate private Markdown drafts only if real benefit beyond direct result. Explicitly selected exact draft revision can be copied into a proposal after validation; do not interpret a filename as publication, and do not load arbitrary workspace paths into terminal result. Start with final text in structured result rather than obligatory artifact selection; retained workspace contents never become canon. Workspace owner must define lifecycle/recovery/cleanup, including quarantine on unknown effects and retention without destroying admitted history.

## 6. Proposal and admission offer

Schema shape (illustrative, strict bounded Zod schema to be frozen after CAM/DOM/LIB/FND concurrence):

```ts
type NarrativeProposal = Readonly<{
  passage: string;
  intentions: readonly { label: string; intent: string }[];
  knowledge: readonly {
    kind: 'identity' | 'lore' | 'attributed-report' | 'private-possibility';
    subjectHandle?: string; // existing authorized subject, not a global ID
    text: string;
    provenance: readonly SourceRef[];
    basis: 'historical-evidence' | 'new-invention' | 'current-fact';
  }[];
  focus: readonly { subjectHandle: string; role: 'identity' | 'place' | 'thread' }[];
}>;
```

Not a freeze of fields/ontology. In particular agree how newly proposed records are named with proposal-local keys and resolved in the same commit, source ranges/quote evidence, effective role/visibility, explicit classification for all affected invention domains, meaningful intent/feasibility and choice-empty/held semantics. Capture identity and revision fences in trusted envelope (never ask model to return its own authority); host binds exact operation/capture to candidate. No model-supplied actor/campaign/tenant ID, provider price, persisted ID, mechanic effect, permission change, canonical SQL or authoritative clock. Passing texture does not require durable record. Deliberate sparse identity/lore promotion and active cue replacement only when relevant, never from mere name appearance. Private possibility/attributed report cannot masquerade as public fact. Never reveal private proposals in choices or errors. A schema-valid object is not proof of semantic correctness: verify bounded sizes/types, exact handles/version and permission, resolve proposed references, reject inconsistent or unauthorized structured effects, and test creative/semantic behavior separately; arbitrary prose cannot be formally certified as contradiction-free.

Storyteller interpretation is pure/read-only validation against immutable capture and authorized evidence; returns a candidate or explicit refusal, no publication. Game operation owner rechecks actor/scope/current state and expected capture revision, exact consumed intention, canon/visibility/invention constraints and operation identity under authoritative transaction; prepare immutable content before transaction, compose Library transaction-scoped reference changes with scene/history/offer writes atomically, read back exact receipt after unknown SQL result. No write-through or distributed transaction; failed immutable content preparation never publishes. No second independent authoritative Storyteller transaction. Known rejected admitted operation preserves consumed boundary; no implicit regeneration, alternate choice, reroll or rewind. Last authorized scene remains visible for pending/failed/unknown; expose sanitized state. Financial attempts settle independently of creative acceptance; schema/admission failure cannot erase an actual cost. On uncertain provider/tool/commit result retain original identity and reconcile with owner; no auto new allowance or new narrative. Cancellation after actual effect retains effect facts. Future repair/regeneration is a separately chosen owner operation, not E1 fallback.

## 7. Source evidence and representative composition

All paths at inspected HEAD, source reads only:

| Anchor | Observed implication |
| --- | --- |
| `packages/ai/agents/package.json` (`f24160bd…`), `src/turn/index.ts` (`e1f1726f…`), `src/composition/index.ts` (`baf64b20…`) | Public `./turn` and `./composition` only, AI SDK 7.0.183, Zod 4.6.7. No legacy mission export. |
| `src/turn/run-turn.ts` (`f7f62f26…`), `ports.ts` (`b1a720a1…`), `limits.ts` (`8d03d9b7…`), `outcome.ts` (`4de33469…`) | Reuse `runTurn(definition, admitted, ports)`; one host-neutral loop; structural batch preflight, sticky stops, final-only object, generic terminal JSON; no permission or domain semantic admission. |
| `src/context/assemble-model-context.ts` (`8d00ea44…`), `message-window.ts` (`667f428a…`) | Native instructions + messages, separate labeled data, lower-only fixture caps, refuse rather than truncate. STO-F01. |
| `src/composition/assemble.ts` (`8a82d4c7…`), `src/tools/local-tool.ts` (`6a14b7a2…`) | Manifest + Node closures; strict `bindLocalTool`, scope narrowed by allowlists, read/write effect facts; effect identity plumbing gap noted above. |
| `packages/ai/models/package.json` (`538d382e…`), `test/integration/agent-turn.test.ts` (`bc2afeda…`), `test/integration/agent-turn-durable.test.ts` (`aae03a65…`) | No runtime export, test-only proposal lane and native Temporal tests; schema-invalid final object refusal, cancellation, duplicate owner and replay cases. Tests inspected selectively, NOT RUN here. |
| [Wave IV convergence](../../committee/foundation-wave-iv/portfolio-convergence.md), [Agents contract](../../../../docs/technical/platform/agent-core.md), [inference holds](../../../../docs/technical/platform/inference.md) | Selected native SDK-shaped host-neutral turn, accepted provider-free specimen only, C01/H01/H02 and LLM gates preserved. Do not use stale earlier README NOT RUN lines as contradiction to later narrow specimen acceptance, or claim production proof. |

Illustrative use of actual public symbols (not compilable whole implementation; `capture`, `assembly`, `limits`, `ports` below are trusted values produced by proposed owners, not new APIs declared to exist):

```ts
import { assembleAgent, type AssembleInput } from '@offscreen/agents/composition';
import { runTurn, type TurnPorts, type AdmittedTurn } from '@offscreen/agents/turn';

async function runWriter(
  assembly: AssembleInput,
  admitted: AdmittedTurn,
  instructions: string,
  ports: TurnPorts,
  interpret: (candidate: unknown) => { ok: true; proposal: NarrativeProposal } | { ok: false; code: string },
) {
  const assembled = assembleAgent(assembly);
  if (!assembled.ok) return assembled; // known refusal, no generation
  // Node composition supplies manifest-exact bindings and trusted generation ports.
  // In durable host only the Workflow-safe definition/capture crosses the allowed boundary.
  const outcome = await runTurn({ manifest: assembled.manifest, instructions }, admitted, ports);
  if (outcome.status !== 'completed' || outcome.code !== 'ok' || outcome.object === undefined) {
    return outcome; // no proposal to admit
  }
  // Parse the version-pinned domain schema, then validate capture/source/permission semantics.
  // Do not call Campaign admission here. FND resolves exact trusted ports/schema/caps.
  return interpret(outcome.object);
}
```

This sketch shows source vocabulary, not a safe production wiring: the supplied ports must bind the exact manifest and task, and the final object remains untrusted until parsed. `resolveBindings()` checks trusted assembly identity in other processes. No runtime import of Zod, Node or Temporal in Workflow-safe turn closure; domain Workflow/activities placement after durable authority decision. Native Temporal specimen does not authorize full-prompt history, worker role/queue or spend. FND owns exact integration proof.

## 8. Proposed physical footprint and conventionality

Current Storyteller workspace manifest absent; no source additions in this handoff. Candidate later footprint, contingent on package-map acceptance and real source need:

```text
packages/domain/storyteller/    [candidate; no activation]
  README.md / package.json / tsconfig.json
  src/index.ts                 curated server entrypoint
  src/missions/                open, continue, captured inputs and definition selection
  src/context/                 scoped orientation and evidence interpretation
  src/prompts/                 code-owned writer instructions and mission variants
  src/tools/                   domain adapters for pinned knowledge and private drafts
  src/proposals/               strict schema + pure interpretation
  test/unit/                   settings/context/proposal/negative fixtures
  test/integration/            provider-free real-harness specimens
```

Approximate 10–18 focused TS/test files plus package metadata at first construction, not a frozen estimate or work packet. Co-locate small functions/schemas; create no empty folders. No Storyteller DB/migration, API module, browser package, provider adapter, new service, Worker role, config/deployment, second cache or generic runtime selected now. Possible domain-owned native Workflow/activities are a separate peer-owned seam, not an app implementation. Apps remain thin; package edges must be rechecked against actual module graph before planning. Immediate documentation handoff: one new E1 draft, one guarded README standing/link edit, no moves or removals; shared catalog untouched.

Alternatives compared: (A) direct structured-only call (smallest, adequate for some scenes but no evidence discovery); (B) existing generic bounded turn with direct final-only path and optional tools (preferred); (C) mandatory multi-agent writing pipeline (unneeded cost and extra failure/coordination, not selected); (D) persistent chat/whole Library prompt (stale authority, cost and leakage, not selected). Use ordinary TS functions + native AI SDK schema/output + current Agents, no added orchestration framework. Upstream guidance consulted (not version-matched repository proof): https://ai-sdk.dev/docs/ai-sdk-core/generating-structured-data ; https://ai-sdk.dev/docs/agents/loop-control ; https://www.anthropic.com/research/effective-context-engineering-for-ai-agents ; https://www.anthropic.com/research/building-effective-agents . Repository pinned source controls actual interfaces. Knowledge recognition: architecture boundaries/ownership and security-and-trust scoped operations + durable-operations uncertain effects favor immutable captures, owner-controlled commit and optional retrieval over shared mutable memory; a measured recurring creative task requiring more than one agent could reopen topology; actual source and negative specimens determine readiness, not generic literature.

## 9. Counterpart offers (send through central custody; no peer acceptance yet)

| Owner | Indispensable request / offer | Latest safe point |
| --- | --- | --- |
| DOM-D01 | Assign exact owner of mission admission/operation capture, creative settings/invention authority, history/current state, proposal validation vs publication, durable orchestration. Storyteller owns writing, not authoritative state. No cycle. | Before boundary freeze |
| CAM-D01 | Capture exact 24k prompt, selected intent and revisions; agree two mission variants, trusted envelope and proposal/receipt schema, choice bounds/held semantics, same-transaction scene + selected Library changes, terminal rejected operation and recovery. No implicit regeneration. | Before freeze |
| LIB-D01 | Generic authorized pinned view + exact version/range reads, bounded discovery and provenance, per-reference current authorization, caller transaction for selected changes. Game ontology lives outside Library. | Before context/proposal freeze |
| WSP-D01 | Private task-bound namespace, list/read/write Markdown, CAS/create preconditions, explicit artifact selection, effect idempotency/readback, restart/retention/cleanup; no automatic publication. Decide necessity for E1 beyond direct output and test-only support. | Before tool/durability freeze |
| FND-D01 | STO-F01 full prompt cap mismatch; STO-F02 trusted schema and finite real output/step limits; STO-F03 private durable payload conflict; effect-key binding/owner readback; complete-only structured result, no streaming initially; one task/Run authority, current AUTHZ before effects, C01 reserve/send/settle, H01/H02 preserved. | Before affected freeze and production binding; provider-free tests only meanwhile |

No peer dossiers modified. Their prepared standing and exact evidence revision were read, not later acceptance. Counterpart semantic disagreements gate only dependent scope. Central owner resolves material product tradeoffs. Offer complete-only publication plus authoritative polling, not raw token previews; re-evaluate streaming only if actual product need. No funding/real provider even if nominally free.

## 10. Discriminating provider-free proof proposal

No runtime tests run by this investigation. Exact fixtures and limits to be selected after peer semantics; separate deterministic safety tests from creative evaluation.

| Specimen | Expected proof / negative |
| --- | --- |
| Open arbitrary non-humanoid or ensemble premise; quiet simple continuation | Exact captured prompt, no forced ontology/drama; direct one final structured step where sufficient, no tools/idle inference. Not a claim of model creative quality. |
| Remembered promise, stale identity and conflicting historical/current text | Correct scoped exact source, not similar-name guess; no-match not proof, sibling/future/private data refused. |
| User redirect abandons planned path; reference-only / mixed domains | No forced old event, no unauthorized new canon, private possibility not fact, no unearned action/reward. |
| Model output contains unknown key, foreign handle, fake provenance, draft publication or mechanic claim | Strict schema/refusal or semantic admission hold; zero authoritative change, no broad grant. Prose-level creative errors need evaluation, not merely Zod. |
| Max prompt and escaped Unicode, too-large tool result/final response | Exact supported input or explicit governed refusal; no clipping or bypass, serialized/token limits enforced, no extra allowance. |
| Workspace stale write, crash-after-write, unknown effect, cancellation | Known no-effect recoverable; known applied retained; unknown quarantined and held, no second execution, exact selected artifact. |
| Duplicate owner/operation, stale scene, revoked reference before read/disclose/publish, unknown commit | No unauthorized data/scene or second send/commit; preserve consumed boundary and last playable scene; stable readback. Test real owner transaction and two-connection races once commissioned. |
| Native durable task restart/replay and payload privacy | Same admitted task and exact capture; no full prompt or credentials in persisted history under current policy, no re-execution of completed effects, no activation until H02. |

Scripted model/ports and fixtures can prove boundaries and sequencing only. Sustained creative quality, cost, real provider policy, storage, deployment and full playable acceptance remain separate gates. Dated historical rehearsals and Wave IV fixture/native results do not prove this writer. Review creative quality with owner-selected varied stories (agency, quiet rhythm, continuity, profile fidelity, world neutrality, privacy); no drama quota or tool count score.

## 11. Remaining decisions and next measurable checkpoint

Before freeze: converge authoritative owner/mission/proposal semantics, exact role/visibility/invention and source reference rules, choice bounds, direct vs optional workspace path, authorized full prompt/context/result limits and schema resolution, privacy-safe durable hosting. Reconcile historical technical docs with accepted successors only at actual ratification. Inspect exact graph/owner source again at freeze and record counterpart offers/agreements at their actual revisions. Independent defense of bounded selected architecture, owner visual decision briefing then ratification; no source commission from this draft. Additional implementation or live activation explicitly held. No provider calls, installs or tests were executed in this investigation. Read-only GitHub evidence; not a local tree audit or full independent review. Relevant governing rules were consulted at inspected revision (targeted sections/excerpts, not a claim of exhaustive full corpus read). Latest relevant session entry could not be enumerated through available code search; current product/dossier and HEAD used instead. No unobserved working-tree or peer state claims.

Session receipt (2026-12-05): owner launched STO-D01 only; inspected actual main and governing/product/agent seams; proposed two missions, optional tools, structured private proposal, no authority or framework duplication; identified prompt-cap, terminal-schema/output-policy, effect-key and durable privacy seams; counterpart offers above, pending convergence. Dossier handoff proposed, not persisted/published by read-only ChatGPT. Next: use counterpart responses and FND corrections to resolve dependent scope; keep no source or spend authority. Separate session entry not written under Wave V dossier-only custody.
