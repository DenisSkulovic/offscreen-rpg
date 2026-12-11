# STO-D01 E1 | Creative writer and proposal boundary

**Standing:** owner-launched active investigation, 2026-12-05. Working draft and counterpart offers only; not frozen, independently defended, ratified, ready or commissioned. Repository `DenisSkulovic/offscreen-rpg`, `main`, inspected `6142776f9b05aa74cbaad4777c3922ea8006d43d`; Wave V prepared baseline `737b5d7c877486ce3d47834652d766c94ab58e00`. Local worktree/dirty paths unobserved. No source, schema, package activation, provider call, live Worker, deployment or spending authorized. Only this dossier changes. Cross-owner acceptance is not implied by the offers below. **Current proposal:** see [Checkpoint 02](#12-checkpoint-02--converging-concrete-writer-contracts-2026-12-05) for refined consumer seams and superseded preliminary offers. **Superseded ownership proposal:** the later owner-supplied [profile-first direction](PROFILE-DIRECTION.md) redirects STO-D01 toward independent versioned creative profiles. This earlier mission/runtime placement, SQL-free whole-package constraint and prior output/tool ceilings are evidence and candidate consumer requirements, not current selected architecture. Keep the underlying creative, authority, exact capture and continuity guarantees for CAM/FND convergence.

## 1. Selected investigation horizon and current reality

Propose the smallest useful narrative-only solo writer: prepared or verbatim opening, continuation of an exact admitted offered intention, coherent proposals for a new passage, meaningful offered intentions and selective descriptive knowledge changes. Preserve exact durable history, reload/resume, ownership enforcement, current permission and the terminal rejected admitted-operation boundary. This follows the selected [product vision](../../../../../../docs/product/foundations/vision.md#first-playable-target) and [play and decisions](../../../../../../docs/product/experience/play-and-decisions.md). No precise clock, mechanics, free-text gameplay continuation, multiplayer, forks, unattended decisions, remote cutaways or new director operations are part of this E1. Those are exclusions of a milestone, not permanent product restrictions. Arbitrary premise is not arbitrary executable capability. Solo is one human participant, not a mandatory permanent protagonist.

The player and writer collaboratively develop a story; the application is neutral about genre, tone, cadence, risk preference and whether there is a grand narrative. Creative direction and invention ceilings are distinct from funding, effort and model selection. An unsupported premise is held or explicitly narrowed by the authoritative game owner, not silently rewritten. No hidden defaults for a humanoid role, tavern, inventory or dramatic climax. Honor the existing proof-specific choice bands without making 2–5 a universal interface count; agree the actual E1 bounds and held-state presentation with CAM/DOM. A quiet story may remain quiet. Idle time does not initiate inference.

Actual state: [package map](../../../../../../packages/README.md) lists Storyteller as a candidate; `packages/domain/storyteller/package.json` was not found at the inspected revision. The prior mission engine was retired by AGF-00; historical D05 docs remain inputs for product semantics, not evidence of installed capabilities. [STATUS](../../../../../../STATUS.md) explicitly excludes renewed playable-game demonstration. Agents has two exports, Models has no callable production export; Library and Workspace are generic proposals. Wave IV provider-free native specimen acceptance does not qualify the game or funded inference. No legacy code reactivation.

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
}> &
  (
    | { kind: 'open' }
    | {
        kind: 'continue';
        sceneRef: string;
        admittedIntentRef: string;
        intentText: string;
      }
  );
```

These are trusted internal capture fields, not public HTTP/model DTOs, not a proposal for a new task table. `operationId` is owner-stable across attempts; task/run/turn and logical attempt/effect identities follow actual Agents/Models contracts; an immutable capture is not continuing authorization. The owner maps current scene/branch/campaign and pinned view references and captures exact effective direction/settings revision before work. Keep immutable facts separate from mutable current permission. Reauthorize each sensitive read, write, delayed disclosure and external effect; propose fresh checks at owner query, before each provider dispatch and in final publication. AUTHZ-M01 remains coordinated: no read-once grant, no promise of instantaneous revoke of already sent data; define exact cutoff and negative proof with FND/LIB/WSP/CAM. Independently governed reference views need independent checks; campaign ownership, task IDs and handles are not grants. No cross-branch/future/sibling content and no user credentials in model arguments. Hidden record fields, raw database/storage keys and other tenants never enter the prompt or user projection. Data sent to a provider must meet current retention/ZDR and financial gates.

Context consists of short trusted instructions, mission and complete original player intent, exact selected intention if continuation, high-signal current situation (including deliberate active scene cues), effective typed creative direction, pinned view catalog orientation, and optional source discovery. Do not dump history or all documents. Current admitted truth, attributed belief/report, historical evidence and private possibility are distinct. Historical passages are inspectable, not current truth. Search hits are leads, no-match is not absence. Stable handles refer to exact authorized pinned revisions; verify source text/offset or quote for material historical claims. New lore is proposed invention, not fabricated evidence. Private plans are never automatically visible. The generic Library holds revisions/metadata, not this ontology. The game decides role/visibility and whether a proposal is admitted. No automatic transfer of scratch files into Library. Exact branch context and provenance persist at the owning game/task boundary, not a new Storyteller memory database. Use `completedTurns: []` for each headless mission. Native message history inside a turn is disposable execution context, not canon.

**Concrete foundation gap STO-F01:** [product vision](../../../../../../docs/product/foundations/vision.md#first-playable-target) and play-and-decisions preserve the complete 24,000 UTF-16-code-unit Story Prompt/customization. `packages/ai/agents/src/context/message-window.ts` `CONTEXT_CAPS.missionInputBytes = 2048`, `initialBytes = 16384`, `stepBytes = 32768`; `resolveCaps()` lowers only. `assemble-model-context.ts` sums mission and input, checks raw UTF-8 bytes, then serializes a JSON user message. A well-formed 24,000-unit BMP prompt may require 72,000 UTF-8 bytes; control-character escaping can require 144,000 bytes for the serialized text alone, before wrapper/other context. Exact transport can expand further with nested serialization. Even plain ASCII at the product maximum fails today. No silent truncation, summarization as replacement, splitting into hidden system messages or direct provider bypass. FND/Agents must select explicit trusted finite consumer caps with actual serialized-boundary and model token admission, including maximal ASCII/BMP/escaped/supplementary text, malformed Unicode/refusal and lower-only policy behavior. Preserve verbatim data or explicitly refuse unsupported input under the governing product contract; do not lower product scope unilaterally. Fixture constraints were intentionally fixture-only; this is a real-consumer gap, not evidence that AGF E1 failed its selected specimen.

**STO-F02:** `runTurn()` uses `StepRequest.terminal` ('text' or 'object'), not a domain schema argument; `TurnOutcome.object` is generic JSON. FND must supply trusted task/definition-version-bound schema and matching output mode at Models proposal lane, not accept a schema from model/user or deep-import private source. Validate same domain schema again at proposal interpretation and semantic invariants at game admission. `fixtureTurnLimits()` reserves only 128 final output tokens, unsuitable as an assumed scene limit; choose separate finite input/step/tool/final-output/cumulative limits and one-step vs exploratory profiles with FND and owner. Direct one-step object is possible with `maxSteps: 1` (finalOnly); existing code will not expose tools there. With tools and `terminal: 'object'`, final-only object is the accepted terminal; an earlier text answer forces reserved final step. No invented provider capacity, rate or cost defaults. Byte caps, JSON overhead, token bounds, final reserve, complete draft/result sizes and tool read/write paging must be tested together; preserve exact refusal, never silently clip. Owner may choose policy effort after seeing representative creative fixtures.

**STO-F03:** current Workflow-safe `runTurn` accepts full `AdmittedTurn.userInput`, constructs native messages and calls `TurnPorts.generateStep(request)` carrying messages. The Wave V catalog and FND dossier record provider-free D1–D8 (29/29) at `737b5d7c877486ce3d47834652d766c94ab58e00`; this is a carried receipt, not a rerun. Native specimen supports restart/replay, but security contract retains ban on credentials and full prompts in Workflow history and requires compact references. Do not place real prompts/library bodies in ordinary persisted Workflow/Activity payloads by copying specimen. FND must reconcile per-step replay with allowed payload custody and revocation/retention, including failure/readback; encryption alone is not assumed to supersede the full-prompt ban. No durable production host until H02 and privacy proof. Component fixtures remain provider-free and isolated.

## 5. Minimal tool surface offer

| Model-facing capability (provisional name) | Owner operation and constraints                                                                                                                                                                                                       |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `find_sources_v1`                          | Library scoped pinned view search/list, bounded leads with stable task-local handles and coverage indication. No global collection enumeration, no claims of absence.                                                                 |
| `read_source_v1`                           | Exact authorized version/range by handle; bounded UTF-8/serialized output, explicit continuation/truncation indicator (bounded page, not hidden clipping). No raw object key or foreign handle.                                       |
| `list_drafts_v1`, `read_draft_v1`          | Workspace private namespace bound by host; scoped relative paths/handles and bounded reads.                                                                                                                                           |
| `write_draft_v1`                           | Workspace write with expected version or create precondition, stable effect identity and owner readback; strict limits and no overwrite of readonly sources. Whole file/patch decision with WSP. No delete needed for first consumer. |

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
  focus: readonly {
    subjectHandle: string;
    role: 'identity' | 'place' | 'thread';
  }[];
}>;
```

Not a freeze of fields/ontology. In particular agree how newly proposed records are named with proposal-local keys and resolved in the same commit, source ranges/quote evidence, effective role/visibility, explicit classification for all affected invention domains, meaningful intent/feasibility and choice-empty/held semantics. Capture identity and revision fences in trusted envelope (never ask model to return its own authority); host binds exact operation/capture to candidate. No model-supplied actor/campaign/tenant ID, provider price, persisted ID, mechanic effect, permission change, canonical SQL or authoritative clock. Passing texture does not require durable record. Deliberate sparse identity/lore promotion and active cue replacement only when relevant, never from mere name appearance. Private possibility/attributed report cannot masquerade as public fact. Never reveal private proposals in choices or errors. A schema-valid object is not proof of semantic correctness: verify bounded sizes/types, exact handles/version and permission, resolve proposed references, reject inconsistent or unauthorized structured effects, and test creative/semantic behavior separately; arbitrary prose cannot be formally certified as contradiction-free.

Storyteller interpretation is pure/read-only validation against immutable capture and authorized evidence; returns a candidate or explicit refusal, no publication. Game operation owner rechecks actor/scope/current state and expected capture revision, exact consumed intention, canon/visibility/invention constraints and operation identity under authoritative transaction; prepare immutable content before transaction, compose Library transaction-scoped reference changes with scene/history/offer writes atomically, read back exact receipt after unknown SQL result. No write-through or distributed transaction; failed immutable content preparation never publishes. No second independent authoritative Storyteller transaction. Known rejected admitted operation preserves consumed boundary; no implicit regeneration, alternate choice, reroll or rewind. Last authorized scene remains visible for pending/failed/unknown; expose sanitized state. Financial attempts settle independently of creative acceptance; schema/admission failure cannot erase an actual cost. On uncertain provider/tool/commit result retain original identity and reconcile with owner; no auto new allowance or new narrative. Cancellation after actual effect retains effect facts. Future repair/regeneration is a separately chosen owner operation, not E1 fallback.

## 7. Source evidence and representative composition

All paths at inspected HEAD, source reads only:

| Anchor                                                                                                                                                                                                                                            | Observed implication                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/ai/agents/package.json` (`f24160bd…`), `src/turn/index.ts` (`e1f1726f…`), `src/composition/index.ts` (`baf64b20…`)                                                                                                                      | Public `./turn` and `./composition` only, AI SDK 7.0.183, Zod 4.6.7. No legacy mission export.                                                                                                                                                          |
| `src/turn/run-turn.ts` (`f7f62f26…`), `ports.ts` (`b1a720a1…`), `limits.ts` (`8d03d9b7…`), `outcome.ts` (`4de33469…`)                                                                                                                             | Reuse `runTurn(definition, admitted, ports)`; one host-neutral loop; structural batch preflight, sticky stops, final-only object, generic terminal JSON; no permission or domain semantic admission.                                                    |
| `src/context/assemble-model-context.ts` (`8d00ea44…`), `message-window.ts` (`667f428a…`)                                                                                                                                                          | Native instructions + messages, separate labeled data, lower-only fixture caps, refuse rather than truncate. STO-F01.                                                                                                                                   |
| `src/composition/assemble.ts` (`8a82d4c7…`), `src/tools/local-tool.ts` (`6a14b7a2…`)                                                                                                                                                              | Manifest + Node closures; strict `bindLocalTool`, scope narrowed by allowlists, read/write effect facts; effect identity plumbing gap noted above.                                                                                                      |
| `packages/ai/models/package.json` (`538d382e…`), `test/integration/agent-turn.test.ts` (`bc2afeda…`), `test/integration/agent-turn-durable.test.ts` (`aae03a65…`)                                                                                 | No runtime export, test-only proposal lane and native Temporal tests; schema-invalid final object refusal, cancellation, duplicate owner and replay cases. Tests inspected selectively, NOT RUN here.                                                   |
| [Wave IV convergence](../../2026-12-10--agent-foundation/reviews/portfolio-convergence.md), [Agents contract](../../../../../../docs/technical/platform/agent-core.md), [inference holds](../../../../../../docs/technical/platform/inference.md) | Selected native SDK-shaped host-neutral turn, accepted provider-free specimen only, C01/H01/H02 and LLM gates preserved. Do not use stale earlier README NOT RUN lines as contradiction to later narrow specimen acceptance, or claim production proof. |

Illustrative use of actual public symbols (not compilable whole implementation; `capture`, `assembly`, `limits`, `ports` below are trusted values produced by proposed owners, not new APIs declared to exist):

```ts
import {
  assembleAgent,
  type AssembleInput,
} from '@offscreen/agents/composition';
import {
  runTurn,
  type TurnPorts,
  type AdmittedTurn,
} from '@offscreen/agents/turn';

async function runWriter(
  assembly: AssembleInput,
  admitted: AdmittedTurn,
  instructions: string,
  ports: TurnPorts,
  interpret: (
    candidate: unknown,
  ) => { ok: true; proposal: NarrativeProposal } | { ok: false; code: string },
) {
  const assembled = assembleAgent(assembly);
  if (!assembled.ok) return assembled; // known refusal, no generation
  // Node composition supplies manifest-exact bindings and trusted generation ports.
  // In durable host only the Workflow-safe definition/capture crosses the allowed boundary.
  const outcome = await runTurn(
    { manifest: assembled.manifest, instructions },
    admitted,
    ports,
  );
  if (
    outcome.status !== 'completed' ||
    outcome.code !== 'ok' ||
    outcome.object === undefined
  ) {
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

| Owner   | Indispensable request / offer                                                                                                                                                                                                                                                                                                        | Latest safe point                                                                 |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| DOM-D01 | Assign exact owner of mission admission/operation capture, creative settings/invention authority, history/current state, proposal validation vs publication, durable orchestration. Storyteller owns writing, not authoritative state. No cycle.                                                                                     | Before boundary freeze                                                            |
| CAM-D01 | Capture exact 24k prompt, selected intent and revisions; agree two mission variants, trusted envelope and proposal/receipt schema, choice bounds/held semantics, same-transaction scene + selected Library changes, terminal rejected operation and recovery. No implicit regeneration.                                              | Before freeze                                                                     |
| LIB-D01 | Generic authorized pinned view + exact version/range reads, bounded discovery and provenance, per-reference current authorization, caller transaction for selected changes. Game ontology lives outside Library.                                                                                                                     | Before context/proposal freeze                                                    |
| WSP-D01 | Private task-bound namespace, list/read/write Markdown, CAS/create preconditions, explicit artifact selection, effect idempotency/readback, restart/retention/cleanup; no automatic publication. Decide necessity for E1 beyond direct output and test-only support.                                                                 | Before tool/durability freeze                                                     |
| FND-D01 | STO-F01 full prompt cap mismatch; STO-F02 trusted schema and finite real output/step limits; STO-F03 private durable payload conflict; effect-key binding/owner readback; complete-only structured result, no streaming initially; one task/Run authority, current AUTHZ before effects, C01 reserve/send/settle, H01/H02 preserved. | Before affected freeze and production binding; provider-free tests only meanwhile |

No peer dossiers modified. Their prepared standing and exact evidence revision were read, not later acceptance. Counterpart semantic disagreements gate only dependent scope. Central owner resolves material product tradeoffs. Offer complete-only publication plus authoritative polling, not raw token previews; re-evaluate streaming only if actual product need. No funding/real provider even if nominally free.

## 10. Discriminating provider-free proof proposal

No runtime tests run by this investigation. Exact fixtures and limits to be selected after peer semantics; separate deterministic safety tests from creative evaluation.

| Specimen                                                                                                | Expected proof / negative                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open arbitrary non-humanoid or ensemble premise; quiet simple continuation                              | Exact captured prompt, no forced ontology/drama; direct one final structured step where sufficient, no tools/idle inference. Not a claim of model creative quality.                            |
| Remembered promise, stale identity and conflicting historical/current text                              | Correct scoped exact source, not similar-name guess; no-match not proof, sibling/future/private data refused.                                                                                  |
| User redirect abandons planned path; reference-only / mixed domains                                     | No forced old event, no unauthorized new canon, private possibility not fact, no unearned action/reward.                                                                                       |
| Model output contains unknown key, foreign handle, fake provenance, draft publication or mechanic claim | Strict schema/refusal or semantic admission hold; zero authoritative change, no broad grant. Prose-level creative errors need evaluation, not merely Zod.                                      |
| Max prompt and escaped Unicode, too-large tool result/final response                                    | Exact supported input or explicit governed refusal; no clipping or bypass, serialized/token limits enforced, no extra allowance.                                                               |
| Workspace stale write, crash-after-write, unknown effect, cancellation                                  | Known no-effect recoverable; known applied retained; unknown quarantined and held, no second execution, exact selected artifact.                                                               |
| Duplicate owner/operation, stale scene, revoked reference before read/disclose/publish, unknown commit  | No unauthorized data/scene or second send/commit; preserve consumed boundary and last playable scene; stable readback. Test real owner transaction and two-connection races once commissioned. |
| Native durable task restart/replay and payload privacy                                                  | Same admitted task and exact capture; no full prompt or credentials in persisted history under current policy, no re-execution of completed effects, no activation until H02.                  |

Scripted model/ports and fixtures can prove boundaries and sequencing only. Sustained creative quality, cost, real provider policy, storage, deployment and full playable acceptance remain separate gates. Dated historical rehearsals and Wave IV fixture/native results do not prove this writer. Review creative quality with owner-selected varied stories (agency, quiet rhythm, continuity, profile fidelity, world neutrality, privacy); no drama quota or tool count score.

## 11. Remaining decisions and next measurable checkpoint

Before freeze: converge authoritative owner/mission/proposal semantics, exact role/visibility/invention and source reference rules, choice bounds, direct vs optional workspace path, authorized full prompt/context/result limits and schema resolution, privacy-safe durable hosting. Reconcile historical technical docs with accepted successors only at actual ratification. Inspect exact graph/owner source again at freeze and record counterpart offers/agreements at their actual revisions. Independent defense of bounded selected architecture, owner visual decision briefing then ratification; no source commission from this draft. Additional implementation or live activation explicitly held. No provider calls, installs or tests were executed in this investigation. Read-only GitHub evidence; not a local tree audit or full independent review. Relevant governing rules were consulted at inspected revision (targeted sections/excerpts, not a claim of exhaustive full corpus read). Latest relevant session entry could not be enumerated through available code search; current product/dossier and HEAD used instead. No unobserved working-tree or peer state claims.

Session receipt (2026-12-05): owner launched STO-D01 only; inspected actual main and governing/product/agent seams; proposed two missions, optional tools, structured private proposal, no authority or framework duplication; identified prompt-cap, terminal-schema/output-policy, effect-key and durable privacy seams; counterpart offers above, pending convergence. Dossier handoff proposed, not persisted/published by read-only ChatGPT. Next: use counterpart responses and FND corrections to resolve dependent scope; keep no source or spend authority. Separate session entry not written under Wave V dossier-only custody.

## 12. Checkpoint 02 | Converging concrete writer contracts (2026-12-05)

**Standing:** owner continued the launched STO-D01 investigation after publishing the initial draft. Remote `main` first read at `8203cd34517efdaf014237f0c2fbcde698fdeaf6`, refreshed to `baf641b27924f06dfc5e544605d7a3dd1074f2fe`. Compared the revisions: three intervening commits add CAM/LIB drafts and append FND wire-custody findings plus their independent notes. No source or governing-rule delta in that comparison. Prior STO draft blob `951ba9bb24bde6f97b6c93e65af77e6d339d7f8d` is verified present; local downloaded draft matches the Git blob. Current `AGENTS.md` adds compact direct delivery for _settled commissioned_ work, not permission to bypass this material design gate. The following refinements supersede the corresponding provisional offers in §§2, 4–6, 8–11; earlier evidence and deferred scope remain. No independent verdict, freeze, ratification, construction or activation. Local worktree unobserved.

### 12.1 Cross-owner census and decision direction

Exact offers read at `baf641b27924f06dfc5e544605d7a3dd1074f2fe`, not acceptance of these designs:

| Peer draft (blob)                                                                              | STO response                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [DOM-D01](../game-domain-decomposition/E1-DRAFT.md) `c5dbe9cc8fda88fe1c64c1e89abaee16452d3231` | Support cohesive Campaign identity/settings/admission/history/publication, Storyteller creative-only, separate future mechanics/progression. Campaign invokes writer; no reverse Campaign import.                                                                                                                                                                                                                                                  |
| [CAM-D01](../campaign/E1-DRAFT.md) `78254c6e8b904e43d63db7747f89f559b1aa675a`                  | Support one admitted game operation as task authority; exact captured opening/continuation, stable operation, no historical offer replay, terminal consumed boundary, atomic Library + scene publication. Campaign owns proposal seal and receipt; Storyteller interprets but never publishes. Explicit player repair remains required for integrated acceptance.                                                                                  |
| [WSP-D01](../workspace/E1-DRAFT.md) `4f64a77542df17e8e4b24ed7e19804a46b507cd1`                 | Support private durable scope, exact stamp, create/CAS replacement, `readSelected` coherent copy and finite lifetime. Consumer distinguishes scratch from candidate; no automatic mounts/promotion, shell or direct player browse. See exact consumer offer below.                                                                                                                                                                                 |
| [LIB-D01](../document-collections/E1-DRAFT.md) `79ee32bc161bdc6e71f4d45009da15e99d438437`      | Support immutable `(collectionId, edition)` membership, separately authorized read-only references, native shared transaction publication and caller-owned semantic labels/authority. Metadata-only find is not enough for some selected recall cases; request bounded cross-document lexical body discovery from actual source owner (12.3). No vector index or product terminology in Library.                                                   |
| [FND-D01](../foundation-integration/E1-DRAFT.md) `bc642e4af5615c15084ba169898410f0c1a21bae`    | Support trusted `generateStep` binding, one authorized logical/physical opportunity initially, exact serialized wire guard before financial reservation/dispatch, same native Run fencing, complete-only result/polling. Private lane timing correction is FND/Models/Usage ownership; no Storyteller provider/finance path. Full-prompt caps, durable payload privacy, effect identity and terminal schema remain specific consumer requirements. |

All responses are author offers at these exact revisions. Later parallel amendments must be rechecked for semantic drift before freeze; a compatible additive peer edit does not retrospectively change this evidence. No peer file or shared catalog changes by STO. The current legacy technical Storyteller links `docs/technical/storyteller/prompts-and-tools.md` and `context-selection-and-recall.md` returned 404 at `8203cd345`; surviving product docs plus pinned historical acceptance govern intent, not the existence of deleted runtime APIs. Reconcile broken links at canonical promotion by their actual owners.

### 12.2 Preserve the SQL-free creative package (source-backed correction)

`eslint.config.mjs:439–460` (`e10a2602a5793c435f889e6b96d8e48ff04d6270`) forbids direct Storyteller DB/AuthN/Nest/Temporal/app imports. `scripts/repo-tools/module-graph.mjs:60–102` (`1b468be039b95902190c167ff99417d3a6c97c89`) includes Storyteller in `SQL_FREE_CLOSURE_ROOTS`; runtime, reexport and dynamic edges matter. FND §9 independently identifies the same restriction. LIB/WSP proposed APIs accept native SQL transactions or DB handles and depend on DB. Consequently the earlier direct runtime-import alternatives are not selected: **Storyteller imports neither SQL-backed Library/Workspace runtime nor Models/Usage; no rule exception.** Campaign-owned server operation/Activity composition imports those owners, obtains current scoped authorization and opens native transaction where needed. It injects only specific already-bound operations into Storyteller's ordinary TS tool-definition functions. A function reference is not authorization: each call still rechecks scope, purpose and current effect fence at the owning operation. No `db`, transaction, raw storage key, provider, credentials, payer, permission grant or generic service locator in Storyteller. Use local structural function parameter types for concrete needs, not a new contracts package, generic capability abstraction or interface registry. No app-level business sequencing.

```text
Campaign (authoritative operation, Node-side composition / Activity)
  -> Storyteller (mission, instructions, output schema, tool contributions)
       -> @offscreen/agents/turn and /composition
  -> Library owner operations + native DB
  -> Workspace owner operations + native DB
  -> FND-approved Models/Usage owner composition
```

Arrows are candidate runtime imports. The last three supply bound functions/ports to Storyteller; they do not depend on it. Campaign owns workload-specific Workflow/Activities; its Workflow imports only deterministic safe code, not the Node-side closure. Exact callable exports and real graph proof remain gated. First package may use `src/missions/{open,continue}.ts`, `src/context/`, `src/tools/`, `src/proposals/`, ordinary versioned writer instructions and `src/index.ts`; no Storyteller workflows/activities, DB, migration, transport or credentialed dependencies selected. Create files only when they have real code.

### 12.3 Read sources for meaning, not just filenames

Concrete first-consumer requirement to LIB/CAM: the accepted [memory and continuity](../../../../../../docs/product/storyteller/memory-and-continuity.md) and [knowledge and perspective](../../../../../../docs/product/gameplay/knowledge-and-perspective.md) include a later callback to the exact words of an admitted promise. If its wording appears only in an old passage, title/path/label search and find-within-a-known-document cannot discover the source. Metadata discovery is valuable for known identities but insufficient for this test. Require bounded ordinary lexical body discovery over the _authorized captured_ source set for the selected integrated recall specimen, or explicitly narrow that product milestone with owner consent. No generic vector/synthesis/index service requested. Compare owner-local SQL lexical search over actual passage storage, Library native `tsvector`/GIN over authorized pinned membership if text is there, or a deliberately capped scan with truthful incomplete coverage. No unbounded full-library walk. Do not index or retain duplicate private plaintext without a privacy/retention and native query-plan decision. Campaign owns immutable passage identity/order; one authoritative text representation must be selected by CAM/LIB, not copy the same canon into competing stores. If passages are Campaign-owned text, bind Campaign's scoped history search; if stored in Library, bind Library search. The writer-facing tool may combine bounded leads from both via ordinary code, preserving exact source identity; no generic federation engine.

Proposed model-facing reads (names versioned; only code-owned allowlisted descriptors):

| Tool              | Minimal arguments and result meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `find_sources_v1` | Strict object `{ query, scope }`, bounded literal/text query, scope chosen among already authorized current records / admitted history / pinned reference material. Result is bounded ordered leads (handle, short description, source category and coverage); no result is proof of fact or absence. Choosing scope cannot add a source.                                                                                                                                                                                                                                                  |
| `read_source_v1`  | Strict `{ handle, startUtf16 }` (start defaults only in trusted adapter via explicit initial value; do not use schema coercion/defaults). Resolve task-local handle against exact captured pin/member/revision; return bounded exact contiguous text with explicit UTF-16 start/end, next offset or end, and read reference for provenance. Reject out-of-range/split-surrogate or foreign/stale input. No invisible clipping or path-as-grant. Full authorized body may be fetched by owning operation within its finite storage cap, never injected whole merely because it was fetched. |

`readRef` is an opaque task-local identifier issued by host for an actual exact disclosed range (or a labeled captured orientation fact), not a model-selected revision, a guessed hash or a permission. Seal resolves references against captured/read records; verify full tuple, scope, revision and range. A search hit is not a read receipt. Store sufficient private provenance for restart/recovery and admission under the existing task/operation custody, not a second Storyteller memory store. FND must decide replay-safe read-result custody; no raw sensitive payload in unapproved history. Exact lexical query dialect, ranking, pagination and current-versus-history retrieval ownership with LIB/CAM before freeze. Initial provider-free fixture can demonstrate this with small synthetic sources; it cannot certify real retrieval quality or native index/security behavior.

Access/disclosure offer for LIB-O1 and AUTHZ-M01: separate _actual access security_ from fictional epistemology. Campaign maps authorized purpose/class to Library's trusted generic access scope, including current restrictions on historical material; each independently governed reference view checked independently. Actual data not authorized for external inference or the intended output audience is excluded before dispatch; no relying on a prompt to redact secrets or on campaign ownership as mount permission. No cross-account shared reference activation in initial owner-private lane until separately selected and proven. Use only writer-eligible fictional material; private possibilities/rumors are labeled as such, never published as current truth merely by retrieval. A private fictional plan influencing narration is a craft/disclosure rule, not a cryptographic guarantee that a model will never mention it. The player projection excludes private records, drafts, receipts and evidence internals by construction; any stronger secrecy promise about arbitrary prose requires separate isolation or withheld context, not a schema claim. Recheck current permission at read, delayed disclosure/external send, and final publication; define serialization/cutoff and revoke-between-read-and-send negative with CAM/LIB/FND. Already-sent authorized bytes cannot be recalled by later revoke. No security-sensitive hidden information in an output-writing model context merely to ask it to keep a secret.

### 12.4 Workspace composition: optional work, durable when used

Preserve the accepted [mission-private Workbench](../../../../../../docs/product/storyteller/library-and-workbench.md#workbench-and-private-preparation) guarantee. Use a single WSP scope per admitted operation, not a permanent writer drive. Campaign creates/recovers it under current task authority; may allocate lazily before first permitted draft effect, with stable identity/expiry and exact retry. No allocation or file effect is necessary on the direct inline path. If creation is uncertain, hold/reconcile exact creation rather than invent a new root. WSP proposed 24h default/7d maximum and replay-window metadata are offers, not Storyteller promises; absolute original task deadline, recovery horizon and cleanup authorization must fit the selected lifetime. No automatic renewal/reopen on retry. Authoritative sealed proposal and admitted history survive Workspace cleanup independently.

The writer needs only two code-owned areas `scratch` and `drafts` (ordinary precreated directories in generic Workspace, not a product-specific feature in WSP). A small E1 adapter accepts canonical ASCII Markdown basenames only, no arbitrary path/relative traversal, then maps area+name to a trusted scoped path. Both are private. `scratch` can be read/written but is not a selectable output. A terminal draft reference selects only `drafts` by exact name and stamp; this is a typed consumer classification plus owner scope and selection validation, never filename-as-authority. No model lifecycle/mkdir/remove, cross-workspace copy, executable files, shell, direct Library mutation or automatic mount in E1. Proposed tools `list_files_v1({area})`, `read_file_v1({area,name,startUtf16})`, `write_file_v1({area,name,expected,text})`; `expected:null` = create-only, positive stamp = exact CAS, never unconditional replace. File result provides stamp/size or bounded page and safe outcome. Writer adapter may support much smaller files than WSP generic caps. All owner scope/IDs/effect keys injected by trusted composition, not tool schema.

Campaign's bound operation checks the current mission and Run/Activity fence in its native transaction before WSP root lock, calls actual WSP operation, and reports applied only after acknowledged commit. Known stale CAS can be returned as recoverable no-effect; lost acknowledgement is not proof of no-effect. `LocalOperation` in `packages/ai/agents/src/tools/local-tool.ts` (`6a14b7a2e369db284f645724c865c3c42ac1dcca`) does not receive `InvocationContext.effectKey`; `TurnPorts.invokeTool` in `ports.ts` (`b1a720a122687c985c94ac6d9816f815d98c0da3`) does. Offer FND/Agents smallest compatible trusted binding: reconstruct `resolveBindings(manifest, trustedInput)` per invocation with a closure over that call's immutable effectKey (source `bindings.ts` `4b6e5a815cc9c3d2ff543b3b61476d2a2f09e4b8` rebuilds and compares the trusted manifest); if this is materially unsuitable, add narrowly typed trusted invocation context to `LocalOperation` rather than a second dispatcher. Never mutable global "current effect" or model-supplied operation ID. FND/WSP agree durable effectKey-to-UUID association and exact readback. This is a feasibility offer, not an installed writer binding. Unknown remains sticky and private; no discard/republish/regenerate until custody resolved.

### 12.5 Mission result V1: one terminal proposal, two ways to provide text

Recommend one shared strict, bounded domain result for `open` and `continue`. TypeScript sketch (proposed, not exported, not compiled; use `z.strictObject` and discriminated unions with inferred types; schema in Node-only Storyteller, not Workflow code). Host carries version/schema identity, admitted operation, capture, manifest and task/Run separately. The model never emits its own actor, campaign, task ID, access class, spend, canonical document ID or permission grant.

```ts
type TextBody =
  | { kind: 'inline'; text: string }
  | { kind: 'draft'; name: string; stamp: number }; // only typed drafts area

type Target =
  | { kind: 'create'; key: string } // unique proposal-local key
  | { kind: 'update'; handle: string }; // exact authorized current editable record

type FactBasis =
  | { kind: 'evidence'; readRefs: string[] }
  | { kind: 'development' } // admitted new passage is its source, not historical claim
  | {
      kind: 'invention';
      domains: InventionDomain[];
      extent: 'local' | 'broad';
    };

type Meaning =
  | { kind: 'fact'; basis: FactBasis }
  | { kind: 'attributed-report'; attribution: string; readRefs: string[] }
  | { kind: 'private-possibility' };

type WriterResult = {
  passage: TextBody;
  intentions: { label: string; intent: string }[];
  records: {
    target: Target;
    recordKind: 'identity' | 'place' | 'thread' | 'lore';
    body: TextBody;
    meaning: Meaning;
  }[];
  focus: {
    target: { kind: 'new'; key: string } | { kind: 'existing'; handle: string };
    role: 'identity' | 'place' | 'thread';
  }[];
};
// InventionDomain: the five existing product domains, not a new taxonomy.
```

This separates document/subject kind from epistemic meaning (earlier §6 conflated them). Existing product five-domain invention matrix applies to all affected new reusable lore/identities; check declared domain set and local/broad extent against captured intersection. Ordinary new events in the admitted passage can advance a story using existing characters/setting, but `development` is not a loophole to establish new reusable world lore under reference-only. A new report may cite the newly admitted passage with its attributed speaker; an empty `readRefs` for such a report means new attribution in this passage, never an old source claim. For evidence-backed records require nonempty actual read references; for new developments the host binds the committed passage as provenance only on admission. Private possibility means a private record, not an occurred event; no active public focus or implicit scheduling. A proposal can update only writable campaign-local records present in capture; reference shelf/history/published passage cannot be overwritten. Create key resolves to owner-assigned document ID during publication (LIB stable owner-derived identity), not model ID; duplicate targets, duplicate keys, missing or role-incompatible focus refs refuse. Replace focus as a bounded set rather than accumulate. No delete, ACL change, mechanics, time, resource effect, actor-control transfer or global lore update in E1. Library stores generic labels/metadata; Campaign maps game role, provenance and access class from accepted domain policy, never blindly copies a model class label.

Proposed initial _design-specimen_ shape ceilings to CAM/FND (not ratified product limits or live provider budgets): passage <=12 KiB UTF-8 after materialization, 1–5 distinct intentions (2–5 ordinary target; 1 genuinely constrained, no artificial padding; zero invalid for this playable boundary, no automatic ending), each label <=120 UTF-16 units, each intent <=512 units; <=4 record changes, each <=4 KiB UTF-8; <=4 focus cues, <=3 evidence refs per evidence-bearing record; total selected text + labels/intents <=32 KiB UTF-8; strict well-formed Unicode and exact aggregate/serialized output cap. Bounded names/keys/refs and metadata must fit selected Library limits. No truncation. These are conservative proposed ceilings for the first proof, not permanent fiction limits. Campaign must agree one-choice/zero/held and terminal reject/repair semantics before freeze. Test duplicate normalized labels/intents and unsupported shape structurally; meaningful semantic distinctness, voice, contradiction and unstated invented domains cannot be certified from arbitrary prose by Zod. Use authoring guidance, positive/negative creative fixtures, and honest qualitative later evaluation; do not promise perfect semantic censorship or use an extra mandatory model critic.

After `runTurn` reports completed/ok, settled cleanup and no unresolved effects: (1) parse exact version-bound strict terminal object, (2) resolve read references/targets/declared semantics against immutable captured facts, (3) if draft refs present, collect all distinct exact stamps (max 5 referenced bodies in this specimen, fits WSP proposed max 8; duplicate selection refused) and `readSelected` under current fence; all-or-nothing, stale/missing/scratch refuses, no latest-by-path fallback, (4) validate materialized byte/shape bounds and produce immutable candidate with exact selected bytes, (5) Campaign persists sealed exact candidate/provenance under existing admitted operation before WSP release, (6) owner prepares Library immutable content outside authoritative SQL transaction, then jointly validates/adopts scene, intentions, canonical refs and receipt using one native SQL transaction. No arbitrary prepared-ref ingestion. `readSelected` yields copied bytes; if Campaign persists in same native transaction it must remain SQL-only and bounded; otherwise persist the exact copied immutable bytes/ref before treating proposal as sealed. Later file edit cannot change seal; no new generation after terminal result just to replace a lost draft. No pending/failed/unknown result published. Financial effects settle even on rejection. Known terminal rejection preserves consumed boundary; explicit repair product policy remains CAM/owner responsibility, never automatic retry. Player sees only authorized published passage/intentions and safe status, not draft tree, private possibility, internal source handles or usage receipts.

### 12.6 Concrete FND consumer envelope and durable privacy

Preserve full exact original 24,000 UTF-16-unit Story Prompt in capture; include it in opening and initially retain the original alongside exact selected intent/effective direction in continuation, until a measured selective orientation strategy demonstrates no loss of governing player intent. No permanent chat (`completedTurns: []`), no whole Library injection. Illustrative Node-only byte witness run in disposable local container, Node v22.16.0 (not pinned repo runtime), using the observed `assembleModelContext` nested `JSON.stringify` wrapper with `mission='open'`, `instructions='Trusted writer'`, empty orientation/procedures and no prior turns:

| 24,000 UTF-16 units     | Raw UTF-8 bytes | inner user-message JSON bytes | outer `{instructions,messages}` JSON bytes |
| ----------------------- | --------------: | ----------------------------: | -----------------------------------------: |
| ASCII `a`               |          24,000 |                        24,099 |                                     24,188 |
| BMP Han character       |          72,000 |                        72,099 |                                     72,188 |
| Supplementary emoji     |          48,000 |                        48,099 |                                     48,188 |
| U+0001 escaped controls |          24,000 |                       144,099 |                                    168,188 |

All exceed the current 2,048 raw mission+input cap; all outer examples exceed current 16,384 initial cap. This reproduces the wrapper sizing only, not a repository compile, actual provider serialization or authorization test. Escaped-control example is a serialization stress witness, not a claim that every control character is supported by storage/product policy. Raw >=72,000 plus mission/other admitted inputs, actual bounded encoded wrapper incl. nested escaping and mandatory orientation, actual model tokenizer/context window and final wire limits must jointly support the accepted input; no silent truncation, or unsupported universal 24k-token equivalence. FND/Agents select trusted finite cap policy, not widening fixture via untrusted per-request override; verify exact maximal legal input + mandatory context through all layers.

Offer FND initial direct (1 final-only step, no tool calls) and investigative (up to 6 steps including final-only, up to 6 tool calls, max 2 per step) _proof profiles_, not production defaults. Keep same native `runTurn`, terminal `object`, exact schema selected from trusted definition/version. For writer tool proof propose 4 KiB raw draft-body limit per write (adequate for short note/record, larger passage may be inline or later consciously raise limit), bounded source pages 4 KiB raw text, result/input serialized caps sized for actual escaping and envelopes (e.g. 32 KiB each with measured boundary checks), cumulative tool output bounded separately (e.g. 96 KiB serialized); reserve a final answer budget large enough for selected result plus actual serialization overhead and tokenizer behavior. Exact token, model route, price, deadline, cumulative input/output and reserved final tokens are FND-owned policy decisions requiring actual allowed model and financial proof; fixture's 128-token final reserve is not valid production guidance. Do not promise every byte-maximum result fits every model tier; refuse/hold without clipping when admitted caps cannot support it. Native structured schema binding and per-step logical/physical custody remain FND/Models; no source or spend activation here. No streaming, persistent conversations, delegation or extra generic capabilities requested for first slice.

**Durable privacy remains material:** FND proposes native Workflow/Activity and minimized payload references. Existing `runTurn` sends complete native messages to its port, and replay observes tool outputs. The security contract's compact-reference/full-prompt-history restriction is not solved by a reference-only Workflow start input. Compare (A) native payload codec encryption of per-step inputs/results, retaining replay but still retaining full encrypted data; needs explicit interpretation/owner acceptance of existing history restriction, retention/access/key rotation/export and no plaintext proof, not assumed sufficient; (B) reference-only history with exact authorized private operation/step payload custody and deterministic replay/readback (no new spend/effect), requiring real FND/Agents design and existing owner integration, not a speculative second engine. A single whole-turn Activity without durable intermediate custody also loses recoverable paid-step/tool effects, so not an automatic alternative. Request FND settle allowed payload representation/cutoff and concrete same-Run replay mechanism before real durable writer freeze; Storyteller will remain host-neutral and SQL-free. Provider-free in-process component specimen may proceed when separately commissioned, not proof of production host, native security, accounting or creative quality. No unapproved plaintext/private payloads, native services or paid calls.

### 12.7 Next measurable checkpoint and proof boundaries

Converged direction: Campaign is task/publication owner; writer receives captured data and scoped function bindings; one generic turn; read-only pinned sources and optional durable private drafts; strict terminal output with explicit inline/draft selection; immutable seal before publication; one-way SQL-free package graph. All five peers have published compatible general directions, but specific offers in this checkpoint are not peer agreements or owner-ratified design.

Indispensable next resolutions: CAM/DOM confirm exact mission/result envelope, role/cue/choice and terminal-repair semantics; LIB/CAM locate authoritative passage text and select bounded lexical body discovery, reference access-class mapping and revocation fence; WSP/CAM/FND confirm exact selection/expiry, stable effect identity and transaction custody; FND/Models/Agents resolve trusted schema, real context/tool/token ceilings, wire custody and durable history privacy/Run start recovery. No cross-owner DML, new financial mode, provider call or Worker activation. Continue independently on pure writer schemas/instructions/proposal interpretation after material seam agreement; hold dependent freeze, no premature independent committee or ratification. Recheck exact peer revision at freeze and use current material-design review, owner visual decision and subsequent separate commission. A focused future proof should demonstrate one-call opening, optional find/read callback, direct and stamped-draft terminal selection, stale stamp, scratch rejection, foreign/guessed evidence, duplicate target/local-key, reference-only/new-lore, private possibility leakage, full-input serialization, unknown effect and coherent rollback; actual native/creative/funded acceptance remains separate. Current validation: compared published main, inspected exact peer/source anchors, executed only Node serialization sizing witness; no repository TS, runtime, native, SQL, provider, or independent design review run.

Session receipt: user confirmed prior handoff pushed, independently verified remote publication, inspected revised peer drafts and governing compact-delivery update, corrected SQL-free dependency direction, refined semantic result and Workspace selection, identified bounded lexical recall and native durable privacy requirements, ran sizing witness. This owned checkpoint records the new offers and unresolved gates, not a shared catalog/peer edit. Local dirty paths remain unobserved. Separate session-index/shared minutes not modified under dossier-only custody.
