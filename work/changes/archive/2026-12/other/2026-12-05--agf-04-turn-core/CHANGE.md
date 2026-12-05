# AGF-04 | Host-neutral turn core

**State:** DONE at source scope 2026-12-05 (Wave IV commission). Source on `change/agf-04-turn-core`; agents tests 97/97, typecheck, turn-closure PASS; limits are fixture limits; Workflow bundle and native NOT RUN; independent source acceptance rides the E1-A joint review.

**Authority:**

- [AGT E1](../../../../../designs/open/agent-execution/E1-DRAFT.md) §6, §6a and §7, and the amendment. The amendment supersedes §6 step 6, the §6a no-recoverable sentence and the §6a specimen (WIV-M01).
- [Ratified record](../../../../../designs/committee/foundation-wave-iv/portfolio-convergence.md) §1, §2.4 cancellation rule, §3.2 and §5 E1-A.

**One outcome.** `runTurn(definition, admitted, ports)` lives in `src/turn/run-turn.ts` and is exported via `./turn`. It is ordinary deterministic TypeScript over `TurnPorts` (`generateStep`, `invokeTool`, `now`, `isCancelled`) and does the following:

- reserves each step before awaiting it, against the original deadline and limits;
- withholds a final-only step from the start;
- runs a structural whole-batch preflight covering membership, IDs, counts, bytes, singleton control batches and hidden or dependent calls;
- reserves all of a batch's attempts synchronously before any await;
- invokes tools serially (fixture limit);
- handles the five tool classes plus `cancelled`: `ok` and `recoverable` enter the committed group, while `denied`, `failed`, `cancelled` and `unknown` stop scheduling;
- commits a complete group through CTX;
- stages exposure selection for the next step;
- applies the structured terminal rule: a text stop under `terminal: 'object'` consumes the reserved final step;
- maps every exit to the closed `TurnState`/`TurnCode` outcome, with known and unresolved effects retained separately.

**Constraints.**

- No retry and no model-controlled limits.
- No imports beyond `ai` types and `./turn` siblings.
- There is no separate "in-process host" module: the in-process host is `runTurn` called with ports closed over an `AbortSignal`, composed by the caller (AGF-05).

**Scale.** 3 serial tasks and 5 paths. No dependency change.

[Source map](SOURCE-MAP.md), [tasks](TASKS.md), [proof](PROOF.md).
