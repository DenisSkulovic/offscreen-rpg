# CAM-D01 | First-playable E1 candidate under central ownership

**Owner direction:** "Commit and continue" after the Wave V central convergence (`f1c68148d`).

**Proposed (central owner, not ratified):** [E1-FIRST-PLAYABLE](../../../designs/open/campaign/E1-FIRST-PLAYABLE.md). Covers the player-visible slice (create from prompt with a built-in Storyteller, opening, choose, reload, history, my stories, Try again) and the two packages and their file trees. Data: Stories `stories`, `story_members`, `story_configurations`; Story Play `story_operations` (one consumed slot per base), `story_attempts` (executions; Try again adds attempt n+1 and keeps the slot), `story_publications` (passage text only in the collection edition). Transactions follow the global lock order. The single-step W1 writer has a strict output schema: paragraphs, 1–8 options, whole-document note changes, no authority fields. A W2 tool-using writer with a task Workspace comes next. The execution and failure table composes C8 and O2. Also: the counterpart contracts needed from LIB/STO/FND and a provider-free proof matrix.

**Central refinement (Superseded part of C6):** writer notes are versioned private documents in the managed story collection, committed with each passage as one edition, so history and forks reconstruct them exactly. They are not in a long-lived Workspace. Workspace enters with W2 task drafts, and desk inventory stays backlog. Convergence C6, §4 and the WSP and CAM READMEs were amended to match.

**Evidence:** actual `@offscreen/agents` `runTurn`/`TurnPorts`/`AdmittedTurn`, DB and TextVersioning exports inspected; product play contract (no universal option count) checked. Tests NOT RUN (design only).

**Next:** LIB managed-mode confirmation (API, `kind` projection), STO built-in resolution, FND capacity and option-C defense; then independent review of the critical-path set.
