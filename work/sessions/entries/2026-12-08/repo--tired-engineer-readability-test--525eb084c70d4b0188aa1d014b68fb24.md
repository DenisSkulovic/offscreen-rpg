# Tired-engineer readability test (2026-12-08)

**Owner direction:** apply this to whatever we develop or touch: "can a tired middle or even junior engineer not familiar with the codebase understand what is happening in the code and the naming, or does he need to squint, mumble a few swear words, and go ask his AI agent to explain it in simple words?"

**Done:** [code quality](../../../../.agents/rules/code-quality.md#the-tired-engineer-test-owner-direction-2026-12-08) owns the test and examples; AGENTS.md states it for every role; review policy, diff review, implementation slice and implementer agents point to it.

**Agent judgment, open to owner change:** a failure is High when the reader could not tell what the code does, would likely get it wrong or could not change it safely. An awkward but understandable name stays Low.

**Evidence:** documentation only; no tests run. Existing source was not swept. Observed example: `packages/commerce/entitlements/src/dispatch-authority.ts` exports two functions that only return `false` to state a rule; no other source references found under `packages/` or `apps/`.
