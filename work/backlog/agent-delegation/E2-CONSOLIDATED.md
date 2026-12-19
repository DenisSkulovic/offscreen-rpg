# Agent Delegation E2 | Consolidated candidate: a research child as an ordinary tool binding

**Standing:** central design custody under the owner's technology-consolidation commission (2026-12-05).

- **Baseline:** `main` `5917cddfd`. The central map is [TECHNOLOGY-CONSOLIDATION](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--domain-capabilities/TECHNOLOGY-CONSOLIDATION.md).
- **Earlier files remain history and evidence:** [E1-NESTED-TURN](E1-NESTED-TURN.md) and [E1-NATIVE-NESTED](E1-NATIVE-NESTED.md) (offline 13/13; native NOT RUN).
- **Status (final convergence, owner commission 2026-12-05):** decision rows carry their standing.
  - **Selected:** owner-selected direction.
  - **Selected, qualification-dependent:** needs the named proof or amendment before technical acceptance.
  - **Binding:** already accepted.
  - **Open:** still to decide.

  Ratification candidate: [E2-RATIFICATION-CANDIDATE](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--domain-capabilities/E2-BASELINE-CANDIDATE.md). **Owner-ratified 2026-12-05** at bounded scope (E2-RATIFICATION-CANDIDATE §10–§11), after independent defense. Not qualified or constructed; **SQ** rows remain conditional on their named proof.

## 1. Product responsibilities (unchanged; README §1)

The research assistant is optional. A writer **may** delegate a focused investigation of already-authorized exact collection views.

| Researcher behaviour                                         | Parent behaviour                       |
| ------------------------------------------------------------ | -------------------------------------- |
| Starts a fresh bounded context                               | Keeps creative judgment and submission |
| Uses ordinary navigation, search and range-read tools        | Direct lookup remains available        |
| Returns concise findings, uncertainties and exact references | —                                      |

Nothing in the flow is mandatory: no required researcher, compulsory stage, handoff, publication by the child, or authority widening.

## 2. Decisions

| Item             | E2                                                                                                                                                                                                                                                                    | Evidence                                                                                                                                                                                             |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mechanism        | **An ordinary tool binding `research({question})`.** Its trusted `invoke` runs the existing Agents `runTurn(childDefinition, admittedChild, ports)`. No delegation framework, handoff protocol or Mastra `agents:{}`.                                                 | Integrated A-tool and B passed T4 isolation 11/11 each. Native Mastra delegation needed an undocumented override (`modifiedInstructions: ''`) to stop parent-injected instructions: **not adopted**. |
| Child context    | Fresh. The server-built child definition carries **only** its own instructions plus the question. It never receives the parent transcript, user message, Workbench bytes, skill bodies or model-supplied instructions.                                                | T4 assertions (integrated)                                                                                                                                                                           |
| Child tools      | Mastra `list_files`, `read_file` and `grep`, plus RET `search_documents`, over **read-only** mounts. These are the parent's base `/story` edition and `/reference/*`, never `/scratch` or working candidates (unless WSP-E2-D1 selects otherwise).                    | integrated T4                                                                                                                                                                                        |
| Budget and spend | Child steps are logical steps of the **same execution attempt and Usage envelope.** Each child generation is an ordinary Models step under T1/T2. The child's cap is a slice of the parent's remaining allowance, enforced by trusted cumulative accounting (FND-E2). | integrated T4 (child sends drawn from the mission budget)                                                                                                                                            |
| Durability       | The child turn runs where the parent's turn runs. Under option 4, child generation and tool steps are their own Activities **within the parent Run** (the E1 same-Run candidate).                                                                                     | Provisional; native NOT RUN (E1-NATIVE-NESTED)                                                                                                                                                       |
| Result           | A bounded text report plus exact references (document id, version, line) projected to the parent as the tool result. Its outcome class is `ok` / `failed` / `unknown` per the child terminal.                                                                         | —                                                                                                                                                                                                    |

**Placement:** `packages/ai/agents` already provides `runTurn`. The `research` binding is about 30 lines in the consumer's composition (Story Play, CAM), because the child's instructions and mounts are product decisions. **No delegation package.**

## 3. Removed proposed machinery

- **Any generic delegation orchestration:** handoff, nested-turn manager, per-collection child or child registry.
- **Mastra native delegation.**

## 4. Remaining decisions and qualification

| ID        | Item                                                                                                                                                                                                                                                                                                                          |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DEL-E2-D1 | **Selected preference, qualification-dependent (DEL-E2-Q1):** same-Run child execution through ordinary trusted invocation. A child Workflow is the fallback only if native proof fails. No generic delegation framework.                                                                                                     |
| DEL-E2-D2 | **Selected:** explicitly scoped, **read-only** access to relevant working drafts when the parent task requires it, as a server-built read-only view of named working paths. No default unrestricted draft access, no scratch access, no child writes and no authority expansion. Child reads never refresh documents at hand. |
| DEL-E2-Q1 | Native nested discriminator (E1-NATIVE-NESTED): cancellation propagation, child `unknown` → parent hold, cumulative budget, exact-Run fencing. NOT RUN.                                                                                                                                                                       |
