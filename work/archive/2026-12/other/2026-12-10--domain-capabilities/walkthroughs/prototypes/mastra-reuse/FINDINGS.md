# Wave V | Mastra reuse: receipt and comparative recommendation

**Correction (2026-12-05, second pass):** §3 verdicts and §4–6 were revised after owner review. The first pass judged Mastra partly against our _chosen architecture_ (per-step Temporal Activities, the five-class outcome protocol, the custom loop) rather than against _required outcomes_. That made the comparison circular. Its recommendation, C′ ("keep everything, align tool names"), is **withdrawn** as insufficiently justified. The receipt (§1) and observations (§2) are unchanged.

**Standing (2026-12-05, Claude Code):** This is an owner-commissioned, bounded native experiment. It is a recommendation for the owner. It is not an adoption, a simplification, a commission or a ratification. Repository `main` was at `9be9e8fd0`, with the owner's ChatGPT specimen files uncommitted and preserved. Production code, manifests, the lockfile, contracts and peer dossiers are unchanged. No provider was called and no credentials were used. All data is synthetic.

## 1. Receipt

| Item                    | Value                                                                                                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Command                 | `bash work/designs/committee/domain-wave-v/walkthroughs/specimens/mastra-reuse/run.sh` (clean temp install)                                                               |
| Host                    | WSL2 Ubuntu 24.04, Node `v24.19.0`, npm `11.17.0`                                                                                                                         |
| Direct pins (unchanged) | `@mastra/core@1.82.0`, `ai@7.0.183`, `zod@4.6.7`                                                                                                                          |
| Resolved lockfile       | sha256 `142dfdf9…e673516`. Identical across two independent clean installs. Copy: [receipt/package-lock.json](receipt/package-lock.json)                                  |
| Specimen hashes         | `specimen.mjs` `f922641f…677777e2` (byte-identical to the handoff); `specimen-extended.mjs` `c76dd499…5d770557`                                                           |
| Result                  | **12/12 PASS**: 4 original cases (W, S, K, A below) and 8 new discriminators (X1–X8). Full log: [receipt/receipt.txt](receipt/receipt.txt) (lab path redacted to `<LAB>`) |
| Footprint               | 154 installed packages, `node_modules` 178 MB, of which `@mastra/core` is 96 MB. Licences are all permissive: Apache-2.0, MIT, ISC, BSD and BlueOak                       |

**Repairs, classified:**

- **Environment/installation defect.** `run.sh` pointed npm user config and global config at the same `/dev/null`, which npm rejects. It now uses two distinct empty files inside the lab directory. Nothing else in the original specimen needed changing.
- **Specimen programming errors during extension.** All were in my own new code, none in Mastra:
  - A standalone `LocalFilesystem` takes relative paths; `/x` means host-absolute and is denied. Only mounted filesystems take `/mount/...` paths.
  - Knowledge tool schemas are Standard-Schema JSON, so `z.toJSONSchema` does not apply.
  - `knowledge_pin` requires an `audience`.
  - The durable stream stays open while suspended, so the test must stop reading on `tool-call-approval`.
- **Upstream limitations.** None of the failures came from Mastra defects. The limitations below are observed behaviour, not crashes.

### Evidence classes

- **PASS:** W, S, K, A and X1–X8, as tabled in §2.
- **Source/docs only:**
  - Durable crash recovery semantics.
  - Run fencing.
  - Skills (`VersionedSkillSource`).
  - State signals beyond pinned Knowledge.
  - The PostHog telemetry default.
  - Release cadence (npm registry metadata).
- **NOT RUN:**
  - Durable crash/kill recovery.
  - Inngest.
  - Any Temporal combination.
  - PostgreSQL-backed Mastra storage.
  - The real `@mastra/memory`.
  - Semantic or vector search.
  - Funded provider wire.
  - Multi-process write races.
  - Skills execution.
  - Observational memory and other processors that add model calls.

## 2. What the native mechanisms actually did

| #   | Exercised (real Mastra, mock LLM only)                                                                                    | Observed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W   | `CompositeFilesystem` with a `/story` rw mount and a `/reference` read-only mount; native tools                           | **50k-line file:** one line read with offset/limit gives 93 B of output. **Edit before read:** refused. **Ambiguous edit:** _returns a string_ rather than throwing; the file is unchanged. **Read-only mount:** a write throws. **`..` escape:** refused.                                                                                                                                                                                                                                                                             |
| S   | BM25 index vs live grep                                                                                                   | After an edit and a delete, the index still returns the deleted file. Grep is correct.                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| K   | Knowledge pages, scopes, `expectedVersion`                                                                                | Another resource's read is reported as "not found" (it does not leak). A stale `expectedVersion` gives a conflict.                                                                                                                                                                                                                                                                                                                                                                                                                     |
| A   | `Agent.generate` with Workspace tools, 5 sends                                                                            | The full transcript is re-sent every step. Repeated identical reads appear twice in later prompts; there is no dedupe. Tool results are formatted text.                                                                                                                                                                                                                                                                                                                                                                                |
| X1  | External change between read and edit; concurrent edits; second tool factory                                              | **External change:** the edit is refused because mtime changed since the read ("modified since last read"). **Concurrent edits:** they serialize; the second is refused because each write clears the read state. **Independent factory:** has its own tracker and refuses. All of this is **in-process only**: an mtime check, not a CAS.                                                                                                                                                                                             |
| X2  | **Minimal custom `WorkspaceFilesystem`** (Map-backed, ~60 lines, 14 methods, no `grep`) mounted with a read-only provider | The **unmodified native tool set** worked: list, read, edit, create, grep across mounts, and the read-only refusal. Grep fell back to readdir/readFile walks. This is the natural integration seam.                                                                                                                                                                                                                                                                                                                                    |
| X3  | `autoIndexPaths` + tool write/edit/rename/delete                                                                          | **Tool writes are not indexed.** A new term is missing, and after a rename the index still points to the old path, which no longer exists. Indexing is a separate manual act. Live grep is correct.                                                                                                                                                                                                                                                                                                                                    |
| X4  | Knowledge schemas, history, **pinned context in real requests**                                                           | **History:** `knowledge_read` has no version input, and `{version:1}` is refused by validation. Page activity stores events without bodies, and the storage contract has no historical-body read. **Pins:** a pin is delivered as a `user` message `<pinned-knowledge>… v2 …`. A host update between steps 2 and 3 is **not** reflected within the run, because pins are memoized per turn.                                                                                                                                            |
| X5  | **Native delegation**: parent with the story, child with a read-only reference workspace and write tools disabled         | **By default the child receives the parent's system instructions and user message** (the full forwarded conversation). `messageFilter: () => []` removes them. The **parent model can inject child instructions** through the delegation tool's `instructions` input, and they reach the child's system context. A model-supplied `resourceId` or `threadId` was ignored by the host. The child's `..` escape was refused. The child's usage is reported in the hook, but child sends are budgeted only by the child's own `maxSteps`. |
| X6  | **Physical sends after one transient 503**                                                                                | **Default agent:** 2 sends. **`maxRetries: 0` only:** still **2 sends**, because the default error processor retries. **`errorProcessorDefaults:false` + `maxRetries:0`:** 1 send. **Wrapped model as dispatch authority** (budget 2): the third send is refused, the run stops, and no extra send happens. **`processLLMRequest` gate:** aborts with a tripwire before the refused send.                                                                                                                                              |
| X7  | Abort during a write tool; host-bound scope                                                                               | **Abort:** the effect is applied anyway. Mastra reports `finishReason: aborted` with the tool result recorded, and makes no applied/unknown distinction. **Host scope:** a per-request filesystem resolver bound the story from host `RequestContext`. A model-supplied `storyId` was **silently accepted and ignored**, not refused; Workspace tool schemas do not reject extra keys, whereas Knowledge tool schemas do.                                                                                                              |
| X8  | `createDurableAgent` (beta) with tool approval, suspend then resume                                                       | 1 send before suspension, 1 after, and exactly 1 tool effect. Resume from a persisted suspended snapshot did not resend. Crash recovery was not exercised. Docs say recovery "can reissue LLM calls (with real cost) and re-execute tool calls", and that a delegation is replayed whole (`docs-harness-durable-agents.md`, Crash recovery).                                                                                                                                                                                           |

### Maturity

- **Release cadence:** 211 stable releases, 1.0.0 (2026-01-20) to 1.87.0 (2026-12-02); `@mastra/memory@latest` already requires core ≥1.85.1.
- **Stability labels:** Knowledge is `@experimental`. Durable agents are "Beta: breaking changes may occur without a major version bump".
- **Telemetry:** `new Mastra()` loads a PostHog client with an embedded key posting to `us.posthog.com` **unless** `MASTRA_TELEMETRY_DISABLED` is set. It is opt-out.

## 3. Capability by capability

**Disposition key:**

- **Native**: adopt the native capability.
- **Thin**: thin adaptation.
- **Custom**: keep the custom implementation.
- **Open**: unresolved.

| Capability                                                                     | Offscreen owner                                                                                | Mastra counterpart                                                                   | Exercised         | Verdict                                                                                                                                                                                                                                                                                                                                                                    | Removable Offscreen work                     | Still application-owned                                                           |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------- |
| Agent turn loop                                                                | `packages/ai/agents/src/turn/run-turn.ts`, accepted in `docs/technical/platform/agent-core.md` | `Agent.generate/stream` (`@mastra/core/agent`)                                       | A, X6, X7         | **Open.** It fails only our _architecture choice_ of one Temporal Activity per step. Running a Mastra agent inside existing Temporal orchestration, with application-owned model and tool boundaries, is untested against the essential outcomes in §4.                                                                                                                    | Possibly the generic loop (2,580 LOC)        | Outcome-level guarantees in §4                                                    |
| Durable execution                                                              | FND Temporal custody (per-step Activities, exact Run)                                          | `createDurableAgent` / evented / Inngest; Mastra workflow store, PubSub and cache    | X8 plus docs      | **Not preferred as a second engine.** It is beta, and its documented recovery resends calls and replays whole delegations. Test Mastra inside the existing Temporal orchestration first. Note that a one-use dispatch permit at the model wrapper would refuse a replayed send; this is untested.                                                                          | —                                            | Durable orchestration                                                             |
| Provider dispatch / finance                                                    | Usage permits; FND injected fetch                                                              | Model object as the choke point; `processLLMRequest`; `errorProcessorDefaults`       | X6                | **Thin**, _if_ the Mastra loop is ever used. Proven: one wrapper sees and can refuse every physical send. Hidden default retry is proven too, so the config must be locked and covered by a version-pinned regression test.                                                                                                                                                | None today                                   | Permits, reservation, disposition                                                 |
| Tool outcome / effect identity                                                 | `src/tools/local-tool.ts`, five-class `ToolOutcome`                                            | Tools return strings or throw; abort gives `aborted`                                 | W, X7             | **Integration concern, low weight.** The essential need is that the _effect owner_ (the operation behind the tool) knows whether an effect was applied, not applied, or is ambiguous. That holds under any runtime. The five-class protocol is our design choice, not a requirement. String refusals only matter for the model-visible message.                            | Possibly the outcome protocol                | Effect classification inside the operation                                        |
| Document file tools (browse, range read, edit, create, grep, reference mounts) | WSP-D01 candidate (`packages/platform/workspace`, planned); RET line-range tools               | `createWorkspaceTools` + custom `WorkspaceFilesystem` + per-request resolver         | W, X1, X2, X5, X7 | **Native model-facing behaviour PASS, with thin adaptation possible.** The guarantee layer has no seam: `writeFile` takes no expected stamp, effect key or receipt. A per-request provider can approximate a stamp-CAS within one tool call (unproven).                                                                                                                    | The tool _bodies_ and their schema design    | SQL CAS, `operationKey` receipts, quota, correspondence, unknown-outcome recovery |
| Live search                                                                    | RET literal/grep (first-class)                                                                 | `mastra_workspace_grep` over provider walk                                           | W, X2, X3         | **Native behaviour matches, Custom for scale.** It walks files, which is fine for small trees; a PostgreSQL trigram pushdown would need the provider's optional `grep`.                                                                                                                                                                                                    | —                                            | Scope-before-rank, exhaustiveness                                                 |
| Indexed search                                                                 | RET PostgreSQL FTS projection in the publication transaction                                   | Workspace BM25 / vector index                                                        | S, X3             | **Custom.** The index lags writes, renames and deletes by design, which violates RET's freshness guarantee.                                                                                                                                                                                                                                                                | None                                         | All of RET                                                                        |
| Persistent knowledge / library                                                 | LIB-D01: versions, editions, frozen adoption, transactional publication                        | Knowledge pages (`@experimental`)                                                    | K, X4             | **Custom.** It has live pages and single-page CAS only: no historical read, no multi-document edition, no consumer-transaction adoption.                                                                                                                                                                                                                                   | None                                         | All of LIB                                                                        |
| Orientation / pinned context                                                   | CTX `overview` (implemented); inventory policy (CAND, walkthrough 03)                          | Knowledge config pins / `PinnedStateProcessor`; state signals (need Memory + thread) | X4                | **Open.** The rendering is good (budgeted, with an overflow line naming unfitted pins), but it requires Mastra Memory/threads, is memoized per turn, and is delivered as a `user` role. It is a **design reference**, not a dependency.                                                                                                                                    | Possibly a planned bespoke inventory format  | Host projection                                                                   |
| Delegation                                                                     | Agent Delegation CAND (nested `runTurn`, shared allowance, no parent transcript)               | `agents: {…}` → `agent-<id>` tool, hooks                                             | X5                | **Thin, partly proven.** Its defaults are unsuitable, but configurable. `messageFilter` removed the parent context (X5b). Instruction injection through the tool input remains; an ordinary tool that calls a child agent with fixed instructions probably avoids it (untested). A shared budget would go through the dispatch wrapper (X6 pattern; untested for a child). | Possibly the custom delegation orchestration | Read-only scope, shared spend                                                     |
| Skills                                                                         | SKL accepted and implemented (`src/skills/*`, ~630 lines)                                      | Agent/workspace skills, `VersionedSkillSource` (content-addressed)                   | Source only       | **Open.** The concept overlaps closely, but it only pays off if the Mastra runtime is adopted. Not exercised.                                                                                                                                                                                                                                                              | —                                            | Digest identity, no-authority activation                                          |
| Context window                                                                 | CTX `message-window.ts` (accepted)                                                             | `MessageList`, `TokenLimiter`, Memory processors                                     | —                 | **Open.** It is bound to the loop choice and was not separately assessed.                                                                                                                                                                                                                                                                                                  | —                                            | —                                                                                 |

## 4. Essential outcomes versus architecture choices

Only the essential outcomes are requirements. Each architecture choice must be justified by the outcomes, not assumed.

| Essential outcome (product)                                                                                               | Architecture choices that currently realize it (challengeable)                                    |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| No accidental duplicate expense                                                                                           | Usage one-use dispatch permits at the wire; per-step Temporal Activities with `maximumAttempts:1` |
| Safe handling of an ambiguous effect (provider send, document write, publication): hold and resolve, never blindly repeat | Five-class `ToolOutcome`; WSP receipt epochs; FND observation custody                             |
| Recovery after process failure without losing admitted state                                                              | Temporal as the platform engine; per-step Activity granularity; a custom turn core                |
| Private documents stay private; the scope is bound by the server, not the model                                           | Manifests, binding narrowing, tool groups                                                         |
| Exact story history; earlier captures never rewritten                                                                     | LIB editions, text-versioning packages                                                            |
| Staging is not commit; selected publication is atomic                                                                     | Workbench package, consumer-owned publication transaction                                         |
| Skills and assistants never grant authority                                                                               | SKL runtime, delegation orchestration                                                             |

**Recovery clarification.** _Safe handling_ of an ambiguous effect is distinct from _guaranteed recovery_ of its result. Some window always exists between a provider (or database) accepting a request and our application durably recording the outcome. No runtime eliminates that window, Temporal included. The requirement is:

- A known completed effect with a recorded result is reused, not repeated.
- A known unapplied effect may be retried safely.
- An ambiguous effect is held, without automatic duplicate expense or publication.

Kill tests can show how each implementation behaves; they cannot prove the window absent.

## 5. Revised position (qualitative, not measured likelihoods)

| Direction                                                                                             | Standing                                                                                                               |
| ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Complete native Mastra adoption, including its durable runtime                                        | **Weak.** It needs a second, beta workflow engine with documented replay of sends and effects.                         |
| Mastra execution with application-owned model/tool boundaries, inside existing Temporal orchestration | **Important, unresolved.** The dispatch boundary is proven in-process (X6). Behaviour under recovery is untested.      |
| Selective reuse (Workspace tools over our provider, X2)                                               | **Credible.**                                                                                                          |
| Direct AI SDK with substantial simplification of our own mechanisms                                   | **Credible.**                                                                                                          |
| Keep current designs and rename tools (first-pass C′)                                                 | **Withdrawn: insufficiently justified.** Rejecting a dependency is not evidence that our alternative is well designed. |

**Measured inputs that still stand:**

- Current loop: 2,580 LOC [M].
- `@mastra/core`: 96 MB; 154 installed packages [M].
- Release cadence: 211 stable releases in ~10.5 months [M].
- Experimental and beta labels [M].
- Hidden retry removable by configuration [M].
- Delegation context removable by `messageFilter` [M].

**Weights:**

| Weight      | Concern                                                                                                                                                                    |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| High        | Knowledge lacks history, which is a strong argument against it as the authoritative store. Durable replay is serious but must be compared with our own ambiguity handling. |
| Medium–high | Cancellation ambiguity. The effect owner must resolve it in any runtime.                                                                                                   |
| Medium      | Hidden retries; child isolation (both configurable).                                                                                                                       |
| Low–medium  | Index staleness (use live grep for mutable files, an index for immutable sources); dependency size and cadence.                                                            |
| Low         | String refusals.                                                                                                                                                           |

## 6. Our own mechanisms to re-examine (NOT assessed)

These need the "what essential outcome fails without it?" question independently of Mastra:

- The Document Workbench package (or ordinary composition in the consumer).
- WSP receipt epochs (the smallest real recovery requirement).
- The custom skills runtime (compared with established Agent Skills loaders).
- Text versioning (compared with plain immutable PostgreSQL revision rows).
- Delegation orchestration (or a bounded child as an ordinary tool).
- Tool groups and capability manifests (does the writer need them?).
- Context assembly and retention (compared with native message management).
- Per-step Activity granularity (compared with a per-run Activity plus an application observation journal).

These are candidates for simplification proposals under the owner's simplification authority. No narrowing is adopted.

**Next step:** one integrated miniature Storyteller comparison of a minimal Mastra-first application and a minimal direct-AI-SDK application against identical outcomes. See [INTEGRATED-SPECIMEN-BRIEF.md](INTEGRATED-SPECIMEN-BRIEF.md). Executed under owner-approved scope: [integrated/RESULTS.md](integrated/RESULTS.md) (45/45 PASS).

## 7. Proof still required before any adoption

- A native PostgreSQL provider with CAS under concurrent processes.
- An effect-key sink through `RequestContext`, with lost-ack recovery.
- Regression tests counting physical sends, pinned to the exact Mastra version (X6 pattern), including memory/observer processors.
- Durable crash/kill recovery, if A is ever considered.
- Enforcement of telemetry disablement in deployment.
- A strict-schema policy for Workspace tools, which currently accept extra keys (X7).
