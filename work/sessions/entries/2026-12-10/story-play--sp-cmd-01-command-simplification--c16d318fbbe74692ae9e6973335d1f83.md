# Story Play | SP-CMD-01 command admission simplification

2026-12-10. Compact direct Change, owner-authorized in the Claude Code session. Built in worktree `offscreen-rpg-sp-cmd-01`, branch `change/sp-cmd-01-command-simplification`, from `main` `9532c7434`. Requirements unchanged.

Existing-story commands are now plain values dispatched directly; `CommandPlan`, the `plan`/`admit` closures, `decision.ts`, `start-opening.ts`, `retryPlan` and `retryPhase` are gone. Quoting and admission share one retry-target read and phase mapping. Unit 417/417 and dependents typecheck PASS; native suites 66/66 in 6 of 8 runs. 2 runs failed one race witness whose outcome depends on which request takes the command-key lock first; baseline 0/6, not proven inherited. Structure gate after prune and diff check PASS. Published for independent built-result review; not joined. See the [Change record](../../../changes/open/sp-cmd-01-command-simplification/CHANGE.md).
