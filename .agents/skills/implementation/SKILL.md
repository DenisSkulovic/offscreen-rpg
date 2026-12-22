---
name: implementation
description: Use when you are the developer of one assigned subtask or one small issue - read its requirements, then the whole mechanism, write the specification tests first, change it in place, keep the structure gate green, verify and report removals. Not for designing a whole feature or planning issues.
---

# Implementation

The developer's procedure for one [subtask](../../references/planning.md#subtasks) of a selected issue, or one small issue. These steps are binding on every developer, whatever client or agent runs them. Do not preload planning or design manuals.

1. **Verify the assignment:** the issue is selected, and the worktree, base, prerequisites and named starting points match the subtask.
2. **Read the requirements first.** Open the linked requirement headings in their specifications before assessing the code; the subtask's summary is not that reading. Classify the work as a [requirements change or maintenance](../../../WORKFLOW.md#two-kinds-of-change). If the requirements are missing, contradictory or stale for the subtask, or the subtask would change behavior they do not authorize, stop and report. Do not invent the requirement from the code.
3. **Read the whole mechanism and its external contract** before rewriting: purpose, callers, state, guarantees and tests, not only the lines the subtask names. Never silently narrow behavior, remove failure handling, or weaken security, financial, durability or recovery guarantees to get smaller code.
4. **Red before any code: [test-driven development](../../rules/test-driven-development.md), only.** Commit the requirement edits alone. Then, for each statement ID the subtask implements, write or change its [specification tests](../../rules/verification.md#tests-are-specification), run them against the unchanged code and see them FAIL for the reason the statement names; commit the tests alone, naming the failures in Evidence. No source file is touched before this commit. A defect fix starts with the test the defect escaped. Do not edit a specification test of a statement the subtask does not change; if one blocks you, stop and report.
5. **Green: design its final form, then change it in place** until those tests pass, and commit the code alone, under [code quality](../../rules/code-quality.md) and the matching stack rule ([web](../../rules/stack-web.md), [data](../../rules/stack-data.md), [server](../../rules/stack-server.md)); use [frontend engineering](../frontend-engineering/SKILL.md) when it applies. Remove superseded code, duplicated state, unused interfaces and obsolete tests within the mechanism; keep behavior, intended capabilities, contracts, boundaries and guarantees.
6. **Keep the [structure gate](../../rules/code-quality.md#structure-gate) green** while building and before handoff, and run the subtask's assigned checks. When the change alters behavior that crosses a process, run the journey once and read its trail ([runtime evidence](../../rules/runtime-evidence.md)).
7. **Stay inside the mechanism.** Ordinary local type, import and fixture repairs are in scope; another subtask's mechanism and shared resources you do not own are not. An unexpected local failure gets one focused diagnosis and one materially changed retry.
8. **Return the [subtask verification record](../../references/planning.md#subtask-verification-record):** paths, what you removed and why, what you kept and why, the gate result, per statement the failing run before the code and the passing run after (a record without the failing run is returned), and any mismatch with the source. Not the whole diff or a new plan.

**Stop and return** `subtask | missing or contradicted contract | file:symbol | decision needed from the tech lead` when the subtask omits a consequential contract (transaction, security, financial, migration, a consequential algorithm) or the source contradicts it. Do not invent the contract.

**Never:** select more work; stage, commit or merge in a shared checkout; start other agents; read secrets; make paid calls; perform destructive operations.
