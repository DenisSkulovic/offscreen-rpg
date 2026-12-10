---
name: implementation-slice
description: Execute one authorized mechanism card (T-ID) or equivalent compact Change: read its requirements, then the whole mechanism, change it in place, keep the structure gate green and report removals; not whole-feature design.
---

# Implementation slice (worker)

Use for one commissioned [mechanism card](../../references/task-execution-standard.md) or a compact direct Change. The [task card](../../references/task-execution-standard.md#worker-duties) owns the worker's duties and receipt; follow it. Do not preload planning manuals.

1. Verify the commission, worktree, base, prerequisites and the card's starting points.
2. Read the authoritative requirement headings the card links before you assess the code. Then read the whole mechanism: purpose, callers, state, guarantees and tests. Follow [worker duties](../../references/task-execution-standard.md#worker-duties).
3. Design its final form and change it in place under [code quality](../../rules/code-quality.md) and the matching stack file ([web](../../rules/stack-web.md), [data](../../rules/stack-data.md), [server](../../rules/stack-server.md)). Remove what the mechanism no longer needs. Keep behavior, intended capabilities, contracts, boundaries and guarantees. Use [frontend engineering](../frontend-engineering/SKILL.md) when triggered.
4. Run `pnpm check:structure` while building and before handoff, plus the card's tests. Never edit quality controls to pass.
5. Return the receipt, including what you removed. Stop on a missing consequential contract or a source contradiction. No staging in a shared checkout, merge, spawning, secrets, paid calls or destructive operations.
