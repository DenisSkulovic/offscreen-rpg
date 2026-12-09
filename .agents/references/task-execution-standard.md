# Task card | one mechanism, one worker

**Owns:** the mechanism card format and the worker's duties. A card (T-ID) belongs to one Change; it is not a standalone [Task](../../work/tasks/README.md) or new authority. The [planner standard](planner-investigation-standard.md) owns investigation, the mechanism map and scale. [Coordination](bounded-parent-orchestration.md) owns dispatch, Git and joins. Model identifiers live only in a client's model policy.

## A card assigns a mechanism, not files

A card gives one worker a bounded **mechanism**: a coherent unit of behavior with its state, callers and tests, for example "the writer-turn loop, its counters, limits and their tests". Inside it the worker reads everything relevant, designs the final form and chooses the implementation. Parallelism comes from independent mechanisms, never from splitting one mechanism across cards by file, which makes each file grow its own guard for a shared invariant.

The worker may not touch another card's mechanism or invent consequential semantics. A planner who cannot yet state the mechanism, its boundaries or a consequential algorithm marks the card **PLANNER-BLOCKED**.

## Card readiness

A card is **READY** when it states:

1. **Mechanism and outcome:** what the worker owns and the observable result.
2. **Starting points:** base SHA, verified paths and symbols, and the affected callers. These are where to start reading, not a limit on what to read.
3. **Requirements:** links to the requirement-set headings this mechanism serves, and the guarantees that must hold.
4. **Boundaries:** the mechanisms other cards own and must not be touched, and each shared resource with its single owner (migrations, lockfile, package exports, workflow and Game Authority files, fixtures, ports, databases).
5. **Consequential algorithm, in full,** when the card touches transaction, security, financial or migration semantics: lock order, allowed states, compare-and-swap condition, idempotency, retry and replay. Otherwise "none".
6. **What disappears:** code, state, interfaces and tests expected to go.
7. **Tests:** what the card's tests must prove, with command and working directory where it owns executable proof, a discriminating negative where one exists, or the named downstream proof owner.
8. **Gate:** `pnpm check:structure`. Every construction card runs it; no card has "no checks".
9. **Stop conditions:** the contradictions or unsafe states that end the work.

About 150 words is a strong default, not a limit. Card readiness is not Change readiness and does not commission execution. Advance a card's state only on observed evidence.

## TASKS.md format

```text
# <Change ID> | cards
Base SHA: <inspected>; recheck before dispatch
Requirements: <target requirement set: links to owning headings>
Shared resources: <resource → owning card>
Cards: T01, T02 in parallel → T03
```

```text
## T01 | <outcome> | READY / PLANNER-BLOCKED / LANDED
Mechanism: <bounded mechanism owned>
Outcome: <observable result>
Requires: <predecessor evidence, or none>
Start from: <paths/symbols and affected callers>
Requirements: <requirement-set links and guarantees that must hold>
Boundaries: <other cards' mechanisms; shared resources and owners>
Algorithm: <consequential algorithm in full, or none>
Disappears: <what is removed>
Tests: <what they prove; command and cwd; negative; or downstream owner>
Gate: pnpm check:structure
Stop: <conditions>
```

A client may attach its own dispatch metadata, such as a model identifier, beside the card; it is not part of the card.

**Example.** Mechanism: writer-turn limits (`agents/src/turn/`, `story-play/src/writing/policy.ts`) and their tests. Outcome: limits come from `WRITER_POLICY` alone. Disappears: the duplicate `{60,120}` and the `min()` reconciliation, unless a second real source exists. Boundary: workflow retry semantics belong to T02. Gate green.

## Worker duties

1. **Verify the assignment:** commission, worktree, base, prerequisites and the named starting points.
2. **Read the authoritative requirements first.** Open the requirement headings the card links, in their canonical owners, and understand them before you assess the mechanism. The card's summary is not that reading. Classify the work as requirements evolution or implementation improvement under the [requirements law](../../AGENTS.md#requirements-are-the-authority-code-is-an-artifact). If those requirements are missing, contradictory or materially stale for the card, or the card would change behavior they do not authorize, stop and report. Do not invent the requirement from the code.
3. **Read the whole mechanism and its external contract** before rewriting: purpose, callers, state, guarantees and tests, not just the lines that look affected. Judge the code against the requirements you just read. Never silently narrow behavior, remove failure handling, or weaken security, financial, durability or recovery guarantees to get smaller code. Reuse verified facts the coordinator supplied; recheck them if the source may have moved.
4. **Design its final form,** then change it in place. Remove superseded code, duplicated state, unused interfaces and obsolete tests within the mechanism. Keep behavior, intended capabilities, contracts, architectural boundaries and guarantees. Follow [code quality](../rules/code-quality.md) and the matching stack file.
5. **Keep the gate green.** Run `pnpm check:structure` while building and before handoff. Fix what it shows in the code; never edit quality controls, split cohesive files, hide logic or delete needed tests to satisfy a number. Read the magnitude report for the files you changed. Run the card's tests.
6. **Stay inside the mechanism.** Ordinary local type, import and fixture repairs are in scope. Do not edit another card's mechanism or a shared resource you do not own. If the card omits a consequential contract, or the source contradicts the card, stop and report; do not invent it. An unexpected local failure gets one focused diagnosis and one materially changed retry ([work authority](../rules/work-authority.md#genuine-early-stop-conditions)).

Planning is not forbidden to a capable worker, but during a commission it does not take product or architecture authority. A worker never spawns workers, stages or commits in a shared checkout, merges, reads secrets, makes paid calls or performs destructive operations.

## Receipt

```text
<T-ID> | PASS / FAIL / NOT RUN | achieved outcome
Changed: <paths>; worktree/commit or none
Removed: <code, state, interfaces, tests removed, and why>
Kept despite expectation: <what stayed and why, or none>
Gate: pnpm check:structure <exit and notable magnitude changes>
Tests: <command, result, negative; or NOT RUN with reason>
Docs: <class; requirement owners read; unchanged or delta; or blocker>
Blocker: <precise contradiction and smallest reproducer, or none>
```

Keep raw logs out of the receipt. Never report an unrun check as PASS; source inspection is not a test result. Report the model and cost when the client can observe them, otherwise "unknown".
