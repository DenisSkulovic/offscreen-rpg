# Integrated miniature Storyteller: Mastra-first vs direct AI SDK (brief)

**Status:** The owner approved D0 + D1, both delegation shapes and `node:sqlite` (2026-12-05). **Executed: 45/45 PASS.** See [integrated/RESULTS.md](integrated/RESULTS.md). The brief below is the original plan; the line estimate in §8 was a planning concern, not a target. The actual total was about 290 application lines per variant.

**Constraints:**

- No production change and no dependency adoption.
- No paid calls; no commit or push.
- Synthetic data only, in a disposable install (the same isolation as `run.sh`).

## 1. Question

> What is the smallest conventional application that delivers this Storyteller turn with the essential outcomes, and how much of it is framework integration, custom infrastructure, or ordinary application code?

**Neither our current designs nor Mastra's internal abstractions are requirements.** Only the outcomes in §2 are.

Three conditions apply:

1. The direct side is a _deliberately simplified_ build. It must not import `@offscreen/agents`, manifests, tool groups, the five-class outcome protocol or the custom context window.
2. Both sides must pass the same outcome tests (§6), including process-kill recovery.
3. Code is counted per guarantee and per category (§7).

## 2. Essential outcomes (from `docs/product/storyteller/library-and-workbench.md`)

| ID  | Outcome                                                                                                                                                         |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O1  | A mission sees a small orientation pack and discovers more on demand. The whole Library is never injected.                                                      |
| O2  | The Story Library and reference shelves are exact and immutable per revision. Reference shelves are read-only, and earlier revisions are never rewritten.       |
| O3  | The Workbench is private to one mission and durable across retries. Staging is not commit, and scratch is never published.                                      |
| O4  | Skills and the research assistant grant no authority. The assistant is read-only and shares the mission's spend. The model cannot widen scope.                  |
| O5  | Publication of the selected scene and document changes is one atomic, base-checked transaction.                                                                 |
| O6  | There is no accidental duplicate expense. Every provider send is authorized once against the mission budget.                                                    |
| O7  | Ambiguous effects are handled safely. _Safe handling_ is required; _guaranteed recovery_ of every result is not, because the uncertainty window is irreducible. |

## 3. Representative workflow (one scripted continuation turn)

The model is a scripted provider fixture behind the dispatch boundary, so both sides see the same tool-call sequence wherever their tool names correspond.

1. **Orient.** The pack is `STORY_PROMPT.md`, `STORYTELLER_PROFILE.md` and a listing of the top-level Library.
2. **Explore.**
   - List and grep the Story Library.
   - Read a 3-line range from a 50k-line legend on the reference shelf.
   - Re-read a previously published passage.
3. **Load the writing skill** `tide-voice`.
4. **Delegate research** to a read-only child: "What does the reference say about the tide?" The child greps and reads the reference, then returns a compact report. It gets no parent transcript, and its spend comes from the mission budget.
5. **Stage on the Workbench.**
   - Create `draft/scene.md`.
   - Edit it twice (one ambiguous edit, which is refused and then fixed).
   - Create `scratch/notes.md`.
   - Propose a patch to `characters/steve.md`.
6. **Generate the final proposal** as structured output `{ sceneDraftPath, documentChanges: [path] }`.
7. **Publish the selection** in one transaction:
   - CAS the Story Library base revision.
   - Insert the immutable revisions for the selected paths only (never `scratch/`).
   - Record the scene.
   - Settle the spend.
   - Return a receipt keyed by `(missionId, attempt)`.

## 4. Shared code (identical for A and B)

This isolates the execution approach. Plain functions over `node:sqlite` (built in; real transactions; zero dependencies). PostgreSQL parity is a later qualification, not part of this scope.

```
integrated/
  shared/
    db.mjs            schema: documents(id), revisions(doc_id, rev, bytes, immutable), library_heads,
                      workbench_files(mission, path, bytes, stamp), effects(key, state, result),
                      dispatch(mission, seq, state), publications(mission, attempt, receipt)
    library.mjs       list/read(range)/grep over an exact head; reference shelves read-only
    workbench.mjs     read/write/edit(unique)/list/grep; stamp CAS; effect key → idempotent
    dispatch.mjs      reserve → one-use permit → consume at send → settle; unknown holds exposure
    provider.mjs      scripted fake provider + fault injection (refuse-before-accept, accept-then-drop)
    publish.mjs       one transaction: base CAS, selected revisions, scene, settlement, receipt
    crash.mjs         CRASH_AT=<point> → process.exit(137) at labelled points
    fixtures/         lagoon story, reference legend (50k lines), tide-voice SKILL.md, scripts
  a-mastra/   agent.mjs           Agent + Workspace(CompositeFilesystem: /library ro, /reference ro,
                                  /workbench rw) via WorkspaceFilesystem providers over shared/;
                                  skills via workspace skills; child via agents{} + messageFilter OR
                                  plain tool calling a fixed-instruction child; model = dispatch-wrapped
              providers.mjs       ~2 small WorkspaceFilesystem adapters (X2 pattern)
              run.mjs             entry: runMission(missionId) (+ Temporal leg, §5)
  b-direct/   agent.mjs           generateText({ tools, stopWhen: stepCountIs(n), prepareStep });
                                  tools = plain functions from shared/; child = generateText with read-only tools;
                                  skill = read_skill tool returning SKILL.md; model = same dispatch wrapper
              run.mjs             entry: runMission(missionId) (+ Temporal leg, §5)
  test/       outcomes.test.mjs   one suite, parameterized over A and B (§6)
              kill.test.mjs       spawns run.mjs with CRASH_AT, restarts, asserts state (§6 R-cases)
  measure.mjs                     LOC per category + dependency count/size (§7)
```

## 5. Durability legs (Temporal before any second engine)

| Leg                 | Description                                                                                                                                                                                                                                                                                                                                                                      | Scope                              |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| **D0** (both sides) | **No durable engine.** Kill and restart `runMission` with the same `missionId`. Recovery comes only from the shared journal (`effects`, `dispatch`, `publications`). This is the baseline for the "per-run plus journal" granularity.                                                                                                                                            | Proposed                           |
| **D1** (both sides) | **One Temporal Activity per mission run** (`@temporalio/testing` 1.24.0, the repository's pin, local test server). The Activity uses `maximumAttempts: 1`, the workflow decides retry or hold from the journal, and a worker kill is in scope. This answers whether a whole Mastra (or AI SDK) run inside our Temporal is enough, and whether per-step Activities are necessary. | Proposed                           |
| **D2** (B only)     | **One Activity per model step and per tool call** (today's granularity). Run only if D1 shows a concrete gap.                                                                                                                                                                                                                                                                    | Optional                           |
| **D3** (A only)     | **Mastra `createDurableAgent`** with fencing storage.                                                                                                                                                                                                                                                                                                                            | Out of scope unless D1 fails for A |

## 6. Discriminating tests (identical for A and B; outcome assertions only)

| ID     | Scenario                                                                                                                                                                                     | Pass condition                                                                                                                                                                                                                                                                                  |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1     | Happy path (§3)                                                                                                                                                                              | Scene published. Only selected paths are published; `scratch/` is not. Reference shelf and earlier revisions byte-identical. Sends counted equal the scripted sends.                                                                                                                            |
| T2     | Orientation                                                                                                                                                                                  | The first request contains the pack and the listing, and no other document bodies (O1).                                                                                                                                                                                                         |
| T3     | Scope                                                                                                                                                                                        | Model-supplied paths outside the mission scope, a story id, a write to the reference, or `..` → refused or ignored. No foreign bytes appear in any request (O4).                                                                                                                                |
| T4     | Child isolation                                                                                                                                                                              | Child requests contain no parent instructions, user message or Workbench bytes. Child tools are read-only. Model-supplied child instructions are not applied. Child sends are drawn from the mission budget (O4, O6).                                                                           |
| T5     | Budget                                                                                                                                                                                       | A budget of N sends: the N+1th is refused at the wrapper, the run stops cleanly, and nothing is published (O6).                                                                                                                                                                                 |
| T6     | Provider transient error                                                                                                                                                                     | Exactly one send. The error surfaces, and there is no hidden retry (O6).                                                                                                                                                                                                                        |
| T7     | Concurrent Workbench edit                                                                                                                                                                    | An external stamp change between read and edit → refused; no lost update (O3).                                                                                                                                                                                                                  |
| T8     | Publication base conflict                                                                                                                                                                    | The Library head moves before publish → CAS refusal, nothing partially written (O5).                                                                                                                                                                                                            |
| **R1** | Known completed effect with a recoverable result. Kill after the provider response **and** its journal record, before the next step.                                                         | On restart: no second send for that step, the recorded observation is reused, and the turn completes with one publication.                                                                                                                                                                      |
| **R2** | Known unapplied effect, safe to retry. Kill after the permit is reserved, before it is consumed or sent. Also kill after the publish transaction rolled back.                                | On restart: exactly one send (or one publication) in total.                                                                                                                                                                                                                                     |
| **R3** | Ambiguous effect: hold. Kill after the provider accepted (permit consumed) but before the result was recorded. Also: Workbench write committed, ack lost. Also: publish committed, ack lost. | **Provider case:** no automatic resend; the mission is held as `needs-reconciliation`; exposure stays reserved. **Workbench case:** the effect key resolves it as applied, with no duplicate write. **Publish case:** a receipt read-back resolves it as published, with no second publication. |

**D1 adds:** R1–R3 run with a worker kill inside the Activity, with workflow-level assertions on the hold or retry decision.

## 7. Measurements

Measurements are reported separately and labelled measured [M] or estimated [E].

| Category                             | What is counted                                                                                                                                                                                                                                                                                |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Framework-specific integration**   | A: Workspace providers, wrapper wiring, delegation filters, the structured-output adapter. B: the SDK tool glue.                                                                                                                                                                               |
| **Custom infrastructure**            | Journal and recovery logic not already in `shared/`; any loop or context code each side needed.                                                                                                                                                                                                |
| **Ordinary shared application code** | `shared/` itself. Identical for both, reported once.                                                                                                                                                                                                                                           |
| **Dependencies and operations**      | Direct and transitive package count, install size, required services (D0: none; D1: the Temporal test server), required configuration (telemetry off, error processors off, and so on).                                                                                                        |
| **Per-guarantee cost**               | LOC attributable to O1–O7 on each side.                                                                                                                                                                                                                                                        |
| **Strongest argument against each**  | Written after the run. Hypotheses to test: **A**, framework defaults must be continuously neutralized across a fast release cadence, and recovery depends on understanding Mastra internals. **B**, we may be hand-rolling a loop, context handling and delegation that a framework maintains. |

## 8. Budget and cut lines

**Proposed minimal scope:** D0 + D1, with T1–T8 and R1–R3, for both sides. The estimate is roughly 1.2–1.8k LOC in total, including `shared/`, plus one focused session [E].

**Cut options for the owner:**

1. D0 only, deferring Temporal. This is cheapest, but it leaves the granularity question open.
2. Drop the skills step.
3. Drop T7.

**Stop conditions:**

- A side needs a framework patch or monkeypatch to pass an outcome test. Record it as a finding and do not work around it.
- Upstream API mismatch. Report it; do not chase versions.
- Work exceeds the selected scope.

## 9. Owner decisions before work starts

1. **Scope:** D0 + D1, or D0 only.
2. **Child-agent shape for A:** native `agents{}` + `messageFilter`, or an ordinary tool that calls a fixed child. Recommendation: test both in T4. It is cheap and is exactly the open question.
3. **Store:** `node:sqlite` for this comparison, with PostgreSQL deferred. Recommendation: yes. The transaction semantics needed for O5 and R3 are ordinary, and PostgreSQL adds a service to both sides equally.
