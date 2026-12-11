# LIVE-EVIDENCE-01 | Proof

Record exact SHA after commit. Commands run from repository root unless noted.

| Check                        | Command                                                      | Result                   |
| ---------------------------- | ------------------------------------------------------------ | ------------------------ |
| Models build                 | `pnpm --filter @offscreen/models build`                      | PASS                     |
| OpenRouter generation lookup | `pnpm --filter @offscreen/models test:openrouter-generation` | PASS (8/8)               |
| Step invoker                 | `pnpm --filter @offscreen/models test:step-invoker`          | PASS (18/18)             |
| Story Play unit suite        | `pnpm --filter @offscreen/story-play test`                   | PASS (341/341, worktree) |

**Requires live supplier (NOT RUN):** authenticated metadata finality on production OpenRouter, account-specific provider naming, operational qualification of final charges.
