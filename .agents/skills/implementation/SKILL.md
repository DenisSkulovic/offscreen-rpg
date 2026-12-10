---
name: implementation
description: Implement one assigned subtask or one small issue as its developer - read its requirements, then the whole mechanism, write the specification tests first, change it in place, keep the structure gate green, verify and report removals. Not for designing a whole feature.
---

# Implementation

The [developer duties](../../references/planning.md#developer-duties) are binding; this skill sequences them. Do not preload planning or design manuals.

1. Confirm the assignment: the issue is selected, and the worktree, base branch, prerequisites and the subtask's starting points match what it names.
2. Read the requirement headings the subtask or issue links, before you assess the code. Then read the whole mechanism: purpose, callers, state, guarantees and tests.
3. For each statement ID the subtask implements, write or change its [specification tests](../../rules/verification.md#tests-are-specification) and run them: they fail now. A defect fix starts with the test the defect escaped.
4. Design its final form and change it in place until those tests pass, under [code quality](../../rules/code-quality.md) and the matching stack rule ([web](../../rules/stack-web.md), [data](../../rules/stack-data.md), [server](../../rules/stack-server.md)).
   - Remove what the mechanism no longer needs.
   - Keep behavior, intended capabilities, contracts, boundaries and guarantees.
   - Use [frontend engineering](../frontend-engineering/SKILL.md) when it applies.
5. Run `pnpm check:structure` while building and before handoff, together with the subtask's assigned checks. Never edit the quality controls to make them pass.
6. Return the [subtask verification record](../../references/planning.md#subtask-verification-record), including what you removed.

**Stop and return** when a consequential requirement is missing or the source contradicts the plan.

**Never:**

- stage in a shared checkout;
- merge;
- start further agents;
- read secrets;
- make paid calls;
- perform destructive operations.
