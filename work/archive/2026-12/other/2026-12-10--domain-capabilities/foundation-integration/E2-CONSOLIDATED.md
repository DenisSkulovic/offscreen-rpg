# FND-D01 E2 | Consolidated candidate: foundation integration and Agents technology substitution

**Standing:** central design custody under the owner's technology-consolidation commission (2026-12-05).

- **Baseline:** `main` `5917cddfd`. The central map is [TECHNOLOGY-CONSOLIDATION](../TECHNOLOGY-CONSOLIDATION.md).
- **Supersedes as active candidate:** E1-DRAFT, E1-MULTISTEP and E1-NATIVE-CUSTODY, **for technology and ownership only**. Every guarantee in those files and in the accepted [Agents contract](../../../../../../docs/technical/platform/agent-core.md) remains binding unless a row below names a proposed amendment.
- **Status (final convergence, owner commission 2026-12-05):** decision rows carry their standing.
  - **Selected:** owner-selected direction.
  - **Selected, qualification-dependent:** needs the named proof or amendment before technical acceptance.
  - **Binding:** already accepted.
  - **Open:** still to decide.

  Ratification candidate: [E2-RATIFICATION-CANDIDATE](../E2-BASELINE-CANDIDATE.md). **Owner-ratified 2026-12-05** at bounded scope (E2-RATIFICATION-CANDIDATE §10–§11), after independent defense. Not qualified or constructed; **SQ** rows remain conditional on their named proof.

## 1. Responsibilities and guarantees (unchanged)

**Standing of each row:**

- **[A]** marks an accepted guarantee from the owner-ratified Wave IV contract (`agent-core.md`) or canonical product policy.
- **[P]** marks an unratified FND predecessor proposal (E1 checkpoints). It is carried forward as a candidate requirement, not as binding authority.

| Responsibility                                         | Binding guarantee                                                                                                                                                                                                                                                                      | Owner                       |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| Admit one story decision; authorize execution attempts | [P] One live attempt per decision. A same-choice retry is a new explicit attempt. No reset or refill. (E1-MULTISTEP §2)                                                                                                                                                                | CAM (Story Play)            |
| Spend                                                  | [P] Atomic T0 admission. T1/T2 bind the exact wire. A one-use permit. No SDK retries. Exact receipts. (E1-MULTISTEP §3; NATIVE-CUSTODY §6.3)                                                                                                                                           | Models, Usage, Entitlements |
| Execute a multi-step writer turn                       | [A] Wave IV turn core: batch admission before effects, five-class tool outcomes, cancellation semantics, `text \| object` terminal. Option 4: **each generation and tool step is its own Activity**, `maximumAttempts: 1` for paid or mutating steps, executor bound to the exact Run. | Agents + native Temporal    |
| Recover uncertain effects                              | [A] `unknown` means hold (five-class outcomes). [P] Recover Recover from the exact owner receipt. No resend after uncertainty. (NATIVE-CUSTODY §6.4)                                                                                                                                   | Effect owners               |
| Private payload custody                                | [P] No private bodies inline in history. Native external payload storage to be qualified. (NATIVE-CUSTODY §6.4)                                                                                                                                                                        | FND investigation (NOT RUN) |
| Fence stale execution                                  | [A] exact-Run executor. [P] Every new effect admission checks the live attempt, epoch and exact Run in the same transaction that commits it (E1-MULTISTEP §2.1)                                                                                                                        | Each effect owner           |

**Why execution granularity stays open.** The whole-mission replay alternative is not qualified. The [recovery discriminators](../walkthroughs/prototypes/mastra-reuse/integrated/recovery-discriminators/README.md) observed decisions replayed onto unseen bytes, and a naive fingerprint broke legitimate replay. **Option 4 stays selected.** Moving to whole-mission Activities would need, at minimum:

- request-fingerprint normalization for each framework;
- an epoch fence proven for a mid-run stale executor;
- owner approval of changed guarantees.

## 2. Technology substitutions (owner-authorized direction)

| Current mechanism                                                                                                                                                          | Substitution                                                                                                                                                                                                                                            | Guarantee preserved by                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agents/src/skills/{parse,bundle,source,activation}.ts` (629 physical lines at `b84049e2e`): strict SKILL.md parse, bundle digest, artifact source, skill activation tools | **Mastra** `WorkspaceSkills` (via `Workspace({ skills: ['/skills'] })`), `createSkillTools` (`skill`, `skill_read`; `skill_search` optional) and `formatSkillsCatalog` (`@mastra/core/processors`)                                                      | **Digest custody:** an exact skill version resolved from `SkillRef {name, digest}` (STO owns the artifacts; refined in STO E2 to Mastra's native `VersionedSkillSource` via `Workspace({ skillSource })`). **No authority from activation:** the skill tools only read. **No scripts:** no sandbox is configured, so no command tool exists. The strict-profile check runs once, when an artifact is published (STO), not on every load. |
| Hand-written file tools (none built yet; TOOL/WSP proposals)                                                                                                               | **Mastra** `createWorkspaceTools(workspace, { readTracker })`, renamed to plain names. **`apply_patch` disabled** (WSP E2: a move becomes write + delete, losing identity); rename uses the WSP `move_file` tool. The read tracker is persistent (§3a). | See §3: each Mastra tool is a trusted binding behind Agents `invokeTool`, so batch admission, outcome classes and effect keys are unchanged                                                                                                                                                                                                                                                                                              |
| Context assembly (`context/`)                                                                                                                                              | **Retained.** Native `instructions` plus `ModelMessage[]`. `workspace.getInstructions()` and the skills catalog become ordinary instruction text.                                                                                                       | Exact LLM proposal lane, complete call/result groups                                                                                                                                                                                                                                                                                                                                                                                     |
| Turn core (`turn/`) and composition manifest (`composition/`)                                                                                                              | **Retained**                                                                                                                                                                                                                                            | Accepted Wave IV contract                                                                                                                                                                                                                                                                                                                                                                                                                |
| `@temporalio/vercel-ai-sdk`, SDK-owned loop, Mastra Agent                                                                                                                  | **Not used.** Unchanged decision; Mastra Agent adds nothing measured (integrated RESULTS §7).                                                                                                                                                           | —                                                                                                                                                                                                                                                                                                                                                                                                                                        |

## 3. Implementation shape

**Binding a Mastra tool as an Agents tool.** This is about 40 lines, the same seam as the specimen's `toAiSdk` in [mastra-env.mjs](../walkthroughs/prototypes/mastra-reuse/workspace-reuse/mastra-env.mjs). Illustrative:

```ts
// packages/ai/agents/src/tools/workspace-tools.ts   (Node-only, exported through ./composition)
import {
  createWorkspaceTools,
  createSkillTools,
  type Workspace,
} from '@mastra/core/workspace';
export async function workspaceToolBindings(
  workspace: Workspace,
): Promise<LocalToolBinding[]> {
  const tools = {
    ...(await createWorkspaceTools(workspace, { readTracker })),
    ...(workspace.skills ? createSkillTools(workspace.skills) : {}),
  };
  return Object.entries(tools).map(([name, t]) => ({
    name,
    kind: WRITE_TOOLS.has(name) ? 'write' : 'read',
    modelSchema: { description: t.description, inputSchema: t.inputSchema }, // schema-only ToolSet entry
    invoke: async (input, { effectKey, signal }) =>
      // trusted binding
      classifyMastraResult(() =>
        t.execute(input, {
          workspace,
          toolCallId: effectKey,
          abortSignal: signal,
        }),
      ),
  }));
}
```

**`classifyMastraResult` maps Mastra results to the five outcome classes:**

| Mastra result                                                                                                                                                                                                                                                                                                                                                                                                                                       | Outcome class                                                                                                                              |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Success text                                                                                                                                                                                                                                                                                                                                                                                                                                        | `ok`                                                                                                                                       |
| `FileReadRequiredError`, `StaleFileError`, `FileNotFoundError`, `FileExistsError`, Mastra `PermissionError` (read-only mount or path outside the fixed mounts), `No mount for path`, schema failure                                                                                                                                                                                                                                                 | `recoverable` (no effect). These are **ordinary file-operation refusals** inside an unchanged, already-authorized scope.                   |
| Offscreen `AuthorityDenied` thrown by a provider or `fence(tx)`: attempt replaced or Run mismatch, participant removed (AUTHZ E), or the **consuming story's own authority** revoked or retired. **Ordinary upstream changes never cause `denied` for a frozen adoption:** upstream edits, visibility, grant or revocation changes, or retirement of the source collection leave an already legitimate adoption valid (LIB frozen adoption, AUTHZ). | **`denied`, sticky stop** (accepted `agent-core.md`: "Authority refused → sticky stop"). Never mapped from Mastra's own `PermissionError`. |
| Any other throw from a `write` tool                                                                                                                                                                                                                                                                                                                                                                                                                 | `unknown`, held with `recoveryRef = effectKey`                                                                                             |

The **effect key is code-owned** (the turn's step and effect ordinal), never the provider's `toolCallId`. Evidence V3 showed provider ids can be reused.

**Per-step call chain (option 4):**

1. A Workflow `runTurn` step calls Activity `generateStep` (Models; T1/T2).
2. Proposals are admitted by the turn core as a whole batch.
3. Activity `invokeTool(name, input, effectKey)` runs. It builds the mission `Workspace` (Library provider mounts, §4) from the **server-bound** mission scope, never from Workflow input, then calls `binding.invoke`.
4. A Library write commits inside the provider transaction, which carries:
   - the fence check (attempt, epoch, Run);
   - a compare-and-swap on `expectedMtime`;
   - an owner receipt keyed by `effectKey`.
5. A lost Activity acknowledgement is resolved from the receipt, never by re-executing the write.

**Proposed file tree change in `packages/ai/agents`:**

```
src/skills/            DELETE (parse, bundle, source, activation)  -> Mastra WorkspaceSkills + skill tools
src/tools/local-tool.ts         keep
src/tools/workspace-tools.ts    NEW (~40 lines): Mastra tool -> LocalToolBinding, outcome classification
src/composition/*               keep; SkillContribution becomes a mount contribution {name, digest}
```

**Dependency:** add `@mastra/core@1.82.0` to `packages/ai/agents` only. Import only `@mastra/core/workspace` and `@mastra/core/processors`. Set `MASTRA_TELEMETRY_DISABLED`. Measured install closure: 145 packages, 177 MB. **NOT authorized for installation by this document.**

### 3a. Read-before-write across Activities (review finding, High)

**Problem (verified at `@mastra/core@1.82.0`):**

- `createWorkspaceTools` defaults to an `InMemoryFileReadTracker` shared only by the tools of one factory call.
- Under option 4, `read_file` and a later `edit_file` run in different Activities, possibly on different workers. An in-memory record does not survive that.
- The wrapper records a read by calling `stat()` **after** `read_file` returns. A write landing between the read and the `stat` would be recorded as "seen".

**Correction:** use Mastra's supported extension point, `createWorkspaceTools(ws, { readTracker })`, with a persistent `FileReadTracker`.

| Concern                            | Candidate                                                                                                                                                                                                |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Storage                            | `working_read(working_set_id, scope, path, revision_read)`, kept with working-file custody (WSP-E2-D4), deleted with the working set                                                                     |
| Revision bound to the bytes served | The provider's `readFile` returns the body and its revision from **one SELECT** and remembers that revision per invocation. `recordRead` persists the **served** revision, never the later `stat` value. |
| Write side                         | `getReadRecord` and `needsReRead` read the row. Mastra passes `__expectedMtime` into `writeFile`, and the provider enforces it atomically.                                                               |
| Scope                              | Records belong to one working set. A new attempt with a new working set starts with no reads.                                                                                                            |

**Lighter alternative, open and preferred for review:** carry exact `{path → served revision}` read observations in the turn's existing durable step results, and pass them into each `invokeTool` Activity through the same `readTracker` interface. That needs no new table. The `working_read` table is kept only as a fallback if this proves infeasible. Choice: FND-E2-D4, qualified by FND-E2-Q5.

## 4. Seams handed to later designs

- **LIB-D01 / WSP-D01:** a Library-owned `WorkspaceFilesystem` provider (PostgreSQL) with these properties:
  - **no** `resolveAbsolutePath`, which closes the leak;
  - `writeFile` that honours `expectedMtime` as a compare-and-swap inside its transaction;
  - every write fenced and receipted;
  - read-only mounts for adopted editions and skills;
  - stable server-owned document ids.
- **RET-D01:** Mastra `grep` inside mounts. Mastra BM25 is not adopted.
- **Delegation:** a child agent is an ordinary tool binding that runs a child turn with a server-built manifest. No Mastra `agents:{}`.
- **STO-D01:** skill artifacts are published immutable bundles plus a strict-profile check at publication.

## 5. Proposed machinery removed

- **The Agents skills runtime: 629 physical lines** (owner-authorized substitution, pending ratification of the Agents amendment).
- **Any planned Offscreen file-tool implementations:** read, write, edit, list, grep, delete and move become Mastra tools.

**Not removed** (an owner decision would be required):

- the turn core;
- context assembly;
- the composition manifest;
- CAP group discovery. **Removal approved by the owner (S-1, 2026-12-05):** the writer has a fixed tool set. It is removed in WVW-06.

## 5a. Simplification candidates (raised, not adopted; owner approval required)

**Owner commission 2026-12-05:** these stay explicit. Keeping per-step execution does **not** justify them permanently. Evaluate each against the actual first consumer when its construction work is prepared. Accepted guarantees stay in force until a specific replacement is approved.

Keeping per-step execution as the binding baseline does **not** establish that these mechanisms are needed. Each one is a candidate for the deletion test. None is re-investigated through new recovery experiments.

| Mechanism (lines on `main`)                                     | Accepted guarantee it serves                                                                           | Simpler candidate to evaluate                                                                                                                                                                       |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `turn/run-turn.ts` + `limits.ts` + `outcome.ts` (about 420)     | Batch admission before effects, five outcomes, cancellation, `text \| object` terminal, LLM-lane steps | AI SDK `generateText` with schema-only tools per step (already used), with admission and outcome mapping as plain functions in the consumer. Compare the size once there is a single real consumer. |
| `context/message-window.ts` (337)                               | Complete call/result groups; one provider continuation marker; bounded context                         | Native `ModelMessage[]` plus AI SDK `prepareStep`/`pruneMessages`-style trimming, if it satisfies the refusal rules                                                                                 |
| `composition/assemble.ts` + `manifest.ts` + `bindings.ts` (385) | Serializable manifest (refs, versions, digests), bindings that narrow and never widen                  | A plain typed definition object per consumer, with digest fields; bindings rebuilt from code                                                                                                        |
| `composition/discovery.ts` (78)                                 | Scoped group discovery (CAP)                                                                           | Fixed tool sets: the writer has about 11 tools (E1 observed)                                                                                                                                        |

## 6. Remaining decisions and qualification

| ID        | Decision or proof                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Why it matters                         |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| FND-E2-D1 | **Selected, qualification-dependent.** **Correction (2026-12-05):** the no-defaults rule is **not** in the ratified `agent-core.md` text. That text says "TOOL validates, authorizes per effect and invokes the trusted binding", and validation failures are `recoverable`. The rule lives in source: `packages/ai/agents/src/tools/local-tool.ts:27` ("Must be a strict object (`z.strictObject`): no transforms, defaults or coercion") and the `bindLocalTool` check at `:158`. It governs **Offscreen-authored local tools** and stays. Mastra tools bind through a separate trusted binding (`workspace-tools.ts`):<ul><li>it accepts their deterministic native defaults at the exact pin;</li><li>it refuses unknown keys;</li><li>it keeps **both** the raw provider input and the effective validated input;</li><li>its effect identity is the code-owned effect key plus `sha256(raw input)` plus the pinned tool version.</li></ul>Amendment offer: ratification candidate §8. |
| FND-E2-D2 | **Selected, qualification-dependent; needs formal amendment:** native Mastra skill discovery and loading replace the custom skills runtime (with STO-E2-D1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| FND-E2-D3 | **Binding baseline:** native Temporal per-step Activities (option 4). Whole-mission replay is not reopened.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| FND-E2-Q1 | Provider negative test: no host path or absolute path in any tool output; compare-and-swap refuses a stale write between read and write                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Specimen showed the defect             |
| FND-E2-D4 | **Selected preference:** exact served-revision read observations travel in existing durable step results and are fed back through the native `readTracker` extension point. The `working_read` table is a fallback only. **Custody:** an observation is `{scope, document_id, revision}`, where `scope` is `working:<area>` or `adoption:<adoption_id>`. It carries **no path and no body**; the provider maps paths to ids. The same document read through two frozen editions yields two distinct observations.                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| FND-E2-Q5 | Persistent read tracker: `read_file` in Activity A followed by `edit_file` in Activity B on another worker succeeds; an intervening external write gives `StaleFileError`; the record matches the served bytes, not a later `stat`. NOT RUN.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| FND-E2-Q2 | Outcome classification for every Mastra error type at the pin, and the `recoverable` vs `denied` split above (`apply_patch` is disabled)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `unknown` vs `recoverable` correctness |
| FND-E2-Q3 | Native payload transport discriminator (NATIVE-CUSTODY §2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Still NOT RUN                          |
| FND-E2-Q4 | Mastra upgrade policy: exact pin and review of tool-output and schema changes per upgrade                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Release cadence                        |
