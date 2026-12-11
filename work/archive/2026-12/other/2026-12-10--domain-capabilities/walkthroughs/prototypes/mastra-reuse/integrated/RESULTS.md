# Integrated miniature Storyteller: results (D0 + D1)

**Status:** owner-commissioned experiment (2026-12-05, Claude Code), scoped by the [brief](../INTEGRATED-SPECIMEN-BRIEF.md).

**Not authorized by this document:** adoption, ratification, any production change, commit or push.

**Conditions:** synthetic data and a scripted provider; nothing paid.

## 1. Receipt

| Item     | Value                                                                                                                                                                                                                                           |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Command  | `TEMPORAL_CLI=<repo-pinned CLI> bash integrated/run.sh` (fresh isolated install)                                                                                                                                                                |
| Pins     | `@mastra/core@1.82.0`, `ai@7.0.183`, `zod@4.6.7`, `@temporalio/*@1.24.0` (repository pin)                                                                                                                                                       |
| Lockfile | sha256 `a4b42ebf…1b4124f04`. Copy: [receipt/package-lock.json](receipt/package-lock.json)                                                                                                                                                       |
| Temporal | Repository-pinned CLI 1.10.1 (server 1.32.2), sha256 `960afddd…0d7c8a`, matching `packages/ai/models/test/integration/durable/fixture-server.ts`. Run as an existing path, loopback only, no UI, in-memory persistence. Nothing was downloaded. |
| Host     | Node 24.19.0, WSL2                                                                                                                                                                                                                              |
| Result   | **45/45 PASS.** D0: 33 (11 per variant × 3). D1: 12 (4 per variant × 3). Log: [receipt/receipt.txt](receipt/receipt.txt)                                                                                                                        |
| Variants | **B** direct AI SDK; **A-tool** Mastra with the child agent invoked from an ordinary tool; **A-native** Mastra with native `agents{}` delegation                                                                                                |

**Crash method.** Every recovery case uses `process.kill(pid, 'SIGKILL')` at a labelled point. The restart is a new OS process. In D1 the replacement is a new Temporal worker process. Evidence is read from two databases:

- `app.db`: the application's data.
- `provider.db`: the fake provider's own charge ledger, written before it returns. It stands in for the provider's own billing record.

**Not run:**

- D2 (per-step Activities): no concrete gap required it.
- D3 (Mastra durable runtime): not commissioned.
- PostgreSQL.
- A real provider.
- Streaming.
- Multi-turn stories.
- Context-window pressure.
- A zombie worker, i.e. a partitioned worker still running while its replacement starts.

## 2. What the same tests established for every variant

| ID  | Outcome demonstrated (A-tool, A-native and B alike)                                                                                                                                                                                                                                                                                                       |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | Scene and document change are published in one transaction. Scratch is never published. The reference shelf and the earlier revision are byte-identical. 19 sends equal 19 charges.                                                                                                                                                                       |
| T2  | The first request carries the orientation pack only, with no unrequested bodies.                                                                                                                                                                                                                                                                          |
| T3  | The foreign story is never in any request. `..` and writes to the reference are refused.                                                                                                                                                                                                                                                                  |
| T4  | Child requests carry none of the following: parent instructions, the user message, Workbench bytes, model-injected instructions, the skill body. Child tools are read-only. Child sends are drawn from the mission budget.                                                                                                                                |
| T5  | With a budget of 10, the 11th send is refused at the dispatch boundary. 10 charges, nothing published.                                                                                                                                                                                                                                                    |
| T6  | A provider error before acceptance gives one attempt, no hidden retry and no charge. The permit is released. The restart sends exactly once more.                                                                                                                                                                                                         |
| T7  | An external change between read and edit is refused. The external text survives, so there is no lost update.                                                                                                                                                                                                                                              |
| T8  | A moved Library head causes the publication to be refused atomically.                                                                                                                                                                                                                                                                                     |
| R1  | A kill after a recorded send (inside the child, or after writes) is followed by a restart that reuses the recorded observations. 0 duplicate charges, 1 publication.                                                                                                                                                                                      |
| R2  | A kill after reserving but before sending is followed by a restart that sends once. Total charges equal scripted sends.                                                                                                                                                                                                                                   |
| R3  | **Provider accepted, observation lost:** **held** across restarts. No resend, the exposure stays reserved, no publication. **Write applied, result lost:** held, no duplicate write. **Publication committed, acknowledgement lost:** reported as published once.                                                                                         |
| D1  | **Whole mission as one Activity** with `maximumAttempts: 1` and a heartbeat. **Worker SIGKILL during the child:** the replacement worker resumes from the journal and publishes once with no duplicate charge. **Kill after provider acceptance:** the workflow returns `held`. **Kill after publication commit:** the workflow returns `published` once. |

## 3. Measured code (non-blank, non-comment lines) [M]

| Category                                           | Lines         | Contents                                                                                                                    |
| -------------------------------------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Ordinary product logic, shared                     | 90            | Library revisions and heads, Workbench with stamps, permits, atomic publication, scope mounts, orientation                  |
| **Recovery machinery, shared, counted separately** | **63**        | Model-boundary journal (replay or one authorized send), write-effect journal, start-of-run hold assessment                  |
| Host entry, shared                                 | 34            | Start or resume, refuse when held, run, publish                                                                             |
| **A: Mastra integration**                          | **73**        | `WorkspaceFilesystem` over the mounts (32); Workspace, agents and hooks wiring (41)                                         |
| **B: direct AI SDK**                               | **70**        | File-tool semantics: range read, unique edit, read-before-write and stamp check, grep, mount scope, skill (56); wiring (14) |
| D1 orchestration, shared                           | 37            | Workflow (17): run, inspect, hold or resume. Worker (20).                                                                   |
| Test fixture and tests (not application code)      | 72 + 117 + 68 | Scripted provider, crash points, suites                                                                                     |

**Application code per variant:** about **290 lines** (90 + 63 + 34 + ~72 + 37) delivers this workflow with all of the guarantees above.

**Dependencies [M]:**

| Variant | Packages | Size   |
| ------- | -------- | ------ |
| B       | 10       | 29 MB  |
| A       | 145      | 177 MB |

Both share the existing Temporal dependency.

## 4. Native behaviour observed

**Mastra:**

- The native `hooks.beforeToolCall` / `afterToolCall` were a sufficient replay and record seam. `toolCallId` is at `context.toolCallId`. Its tools can be renamed to the conventional names.
- Read state is cleared after _any_ edit attempt, including a refused ambiguous edit. A re-read is required; the shared script now includes one.
- `CompositeFilesystem` reports paths relative to the mount. For example, the Workbench file `/workbench/story/passages/0002.md` is shown as `/story/passages/0002.md`, the same as a Library path. That is a real model-confusion risk.
- **Native delegation is unsafe by default and needed two overrides:**
  - `messageFilter: () => []` stops parent context being forwarded.
  - `onDelegationStart → { modifiedInstructions: '' }` stops instructions injected by the parent model. This field is typed in `agent.types.d.ts` but absent from the bundled docs, and the neutralization relies on `''` being falsy in the source. That is fragile across releases.
- With those overrides, native delegation passed everything, including replay of child sends.
- Workspace skills worked natively through a `skill` tool and an `<available_skills>` block.

**Both frameworks:**

- Each framework's own loop replays deterministically when every send is answered from the journal by sequence number. This holds through delegation, because child sends pass through the same model object.
- No custom loop and no context reconstruction was needed.

## 5. Failed hypotheses

1. **"Mastra means substantially less application code."** Failed. A needs 73 lines and B needs 70. Mastra's file tools save B's 56 lines of semantics. A pays that back in a storage adapter, hook wiring and delegation neutralization.
2. **"Native Mastra delegation with filtering satisfies isolation."** Failed until the undocumented override was added.
3. **"Mastra's loop cannot run safely inside Temporal"** (my first pass). Failed. A whole-run Activity plus a two-boundary journal passed R1–R3 with worker kills.
4. **"Per-step Activities are necessary for safe recovery"** (our current design). Not supported for the outcomes tested. D1 met R1–R3 without them.
5. **"Recovery requires a custom agent loop."** Failed. Both frameworks' native loops recovered via replay at the model and write-tool boundaries.

## 6. Residual application responsibilities (any framework)

> **Update (2026-12-05):** the discriminators for replay divergence and stale workers were run and then stopped by the owner, unresolved. See [recovery-discriminators/README.md](recovery-discriminators/README.md).
>
> - **Divergence:** both hazards were confirmed at baseline (V1 and V2 failed on every variant).
> - **Fingerprint correction:** the naive request fingerprint fails closed on legitimate Mastra and AI SDK replay. Correct normalization is an unmeasured cost.
> - **Stale worker:** the mid-run stale-worker case is unproven.

These remain ours regardless of framework:

- Spend permits.
- The two journals.
- Hold-and-reconcile. The reconciliation of a held mission was **not built**; a provider-side lookup or operator decision would be needed.
- The publication transaction.
- Server-side scope binding.
- Effect custody for writes.

**Unproven risks:**

- **Replay divergence detection.** Replay keyed by sequence number assumes the same send order. A framework feature that adds or reorders model calls would silently mismatch. Candidates are parallel tool calls, memory or title processors, and background tasks. A request fingerprint check is needed, and Mastra's per-message `createdAt` means it must be normalized.
- **Zombie-worker fencing.** A mission attempt epoch checked inside the journal and publication transactions would be needed.
- **Context drift after replay.** Reads re-execute, so post-journal live steps can see a newer Workbench than the original run did.
- PostgreSQL isolation, long-mission replay cost, real-provider streaming, user cancellation and multi-turn context.

## 7. Recommendation

The largest finding is independent of A versus B. The essential outcomes tested here needed about **100 lines of agent-specific infrastructure**: 63 of recovery plus 37 of Temporal orchestration, on top of a framework's native loop. That compares with the accepted `packages/ai/agents` core (2,580 lines) and its per-step Activity design. The comparison is indicative, not like-for-like, because the specimen omits several accepted capabilities:

- Tool groups and discovery.
- Context caps.
- Multi-turn history.
- The object terminal.
- Production limits.

**Proposed simplification (requires owner approval, not adopted):** evaluate replacing the custom turn core and per-step Activity granularity with:

- a framework-native loop,
- a model-boundary and write-boundary journal,
- one Activity per mission run.

Before that, check each omitted accepted capability with the question "what essential outcome fails without it?" (FINDINGS §6).

**A versus B:** I prefer B, the direct AI SDK, for now.

| Factor                           | B (direct AI SDK) | A (Mastra)                                                      |
| -------------------------------- | ----------------- | --------------------------------------------------------------- |
| Application code                 | 70 lines          | 73 lines                                                        |
| Dependencies                     | 10 packages       | 145 packages                                                    |
| Defaults to neutralize           | None              | Error-processor retries, delegation transcript and instructions |
| Undocumented behaviour relied on | None              | Delegation override                                             |
| Telemetry                        | None              | Opt-out                                                         |
| Path display                     | Ours              | Mount-relative quirk                                            |

Adopt Mastra's tool _conventions_ (names, inputs, read-before-write, unique edit). Those already proved interchangeable in this specimen.

**Strongest argument against B:** our 56 lines of file tools are a toy. Production-grade semantics (encoding, binary detection, large-file limits, grep bounds, path normalization) are where Mastra's maintained implementation earns its keep. I estimate 300–500 lines to reach parity [E].

**Strongest argument against A:**

- Footprint and release cadence (211 releases in about 10.5 months).
- Two unsafe defaults, one neutralized only through an override missing from the docs.
- Mount-relative path display.
- Opt-out telemetry.
- Recovery still depends entirely on our journal, so Mastra's durability features add nothing here.

**What would change my mind toward A:**

- Production-grade tools measurably exceed about 500 lines.
- We need Mastra's search, skills discovery or Memory natively.
- Mastra documents and stabilizes the delegation overrides.

**What would make the core simplification fail:**

- A zombie-worker or replay-divergence case that the journal cannot fence cheaply.
- An accepted capability from the omitted list that the frameworks cannot carry.
