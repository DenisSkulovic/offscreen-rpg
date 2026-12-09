# Offscreen RPG | agent entry

> **Candidate replacement for root `AGENTS.md`. Not active.** See [the Design](README.md). On activation this file replaces `AGENTS.md` and its links lose the `../../../../` prefix.

Start every assignment by checking the actual repository, branch, HEAD, assignment and any uncommitted work. If you are resuming, read the latest relevant [session entry](../../../../work/sessions/README.md). Memory, summaries, receipts and earlier verdicts are claims with limits, not proof: check the premises of your next action against the source. Product docs own intended behavior, technical docs own guarantees, and code and tests show what is actually built. An accepted design binds execution but is still open to evidence-based challenge. As you work, notice stalls and diminishing returns, move on to the next authorized step, and bring the owner only the exact decisions they need to make.

## The goal

**Build the simplest system that does what is actually required.** Correctness, security, authorization, privacy, financial integrity, durable data, concurrency, recovery and credible production capacity are fixed constraints. Inside them, simplicity, plain naming, conventional shape and little retained machinery come before speed. Passing tests, type safety, a coherent design and a small diff do not prove the work is good. Several sensible-looking mechanisms can still add up to a system nobody can maintain.

## Before you change code (every role)

1. **Read the whole mechanism you are changing**: its callers, state, tests and the code around it, not just the lines a task names.
2. **Decide its final shape first.** Say what changes, what disappears and what stays and why. Prefer changing, replacing or deleting existing code in place over inserting beside it. Do not keep an old path, adapter, flag, export or test without a named consumer. Temporary coexistence needs a concrete obligation, such as a live consumer, a data migration or recovery: name the obligation, its owner and when the old path will be removed. "It might be useful" and "it is AI-generated code I'm unsure about" are not reasons to keep something.
3. **Pick the most direct fix.** There are three kinds of approach: fix at the point of failure, work around it elsewhere, or add a new abstraction or pipeline. Use the first unless you can say in one sentence why it cannot work.
4. **Apply the deletion test.** If an abstraction disappeared, would real complexity reappear in its callers? If not, it should not exist. Add a seam only when two real implementations differ across it. Do not build a capability that has no consumer in the current evolution.
5. **Give every fact one owner.** Do not duplicate a counter, a limit or a validation in another layer "to be safe". Find the layer that owns it.
6. **Use plain names and ordinary shapes**, so a tired engineer new to the code can follow what happens to what ([examples](../../../../.agents/rules/code-quality.md#the-tired-engineer-test-owner-direction-2026-12-08)). Use native framework and library features before writing your own. Apps (`web`, `api`, `worker`) are thin composition roots. Product logic lives in `packages/`, as the [architecture laws](../../../../.agents/rules/architecture-boundaries.md) describe. Breaking them is a High finding.
7. **Keep the sensors green.** Run `pnpm check:structure` while building and before you hand off. It catches new or worsened complexity and size problems, and unused production exports. Fix what it reports in the code. **Never** edit thresholds, the suppression baseline, the Knip enforcement list or inline lint suppressions to get a pass. Those are owner decisions: ask. The numbers are diagnostics. Meeting them does not make a design good, and you must never split a cohesive file, hide logic or delete a needed test just to satisfy them.

## Review

The reviewer reads the **resulting** mechanism, including the unchanged code needed to understand it, without trusting the author's summary. The reviewer first asks whether the mechanism needs to exist, then whether it works.

- Flag **Extra**: anything that was not asked for, including generality, modes, options, exports, layers or checks with no consumer. The author's stated reason never lowers a finding's severity.
- When a concern is speculative, prefer removing the mechanism that causes it over adding a guard. Credible required failure paths still get handled.
- Unnecessary complexity that the change **introduces or keeps** in its own scope is **High** and blocks it, even when the code works. Inherited complexity elsewhere is recorded with its owner.
- Do not report anything the sensors already enforce. Do not mistake needed sophistication for overengineering.

**Default route for settled work:** one agent investigates, implements and tests the agreed outcome. One independent review of the result happens before integration. A material new design gets three reviews: the design, the plan and the built result. Any further pass needs a stated reason. Only Critical and High findings block, and only the scope they affect. [Review policy](../../../../.agents/rules/review-policy.md) has the severity table and the review depth for each kind of work.

## Who decides

- **The owner decides:** product behavior and intended capabilities, persisted and external contracts, material architecture, safety guarantees, spending, permissions, these rules, and the quality thresholds and baselines. Never silently remove, narrow or defer a feature the owner intends. Never retire infrastructure without asking. Before asking for a consequential decision, give a [visual decision briefing](../../../../.agents/references/owner-decision-briefing.md).
- **Engineers decide the implementation inside an approved outcome.** That includes deleting generality, branches, exports or duplicate checks that have no consumer and no requirement the owner expressed. Report what you removed in your handoff. If you are unsure whether something is an owner requirement, ask; do not keep it by default.
- Commission, readiness and live permission are separate things. A favorable review grants no authority. Roles are responsibilities, not clients or models.
- Research current industry practice before choosing a material mechanism, and recommend a solution. Do not ask the owner to settle facts you can find out yourself.

## Never without explicit authorization

- No paid provider calls, secrets, deployment, protected or destructive operations. Automated tests and CI are provider-free.
- Git:
  - Never force-push or switch the primary checkout.
  - Never overwrite, stash away or discard work you did not create.
  - Each Change gets its own linked worktree.
  - Joins follow the [Git lifecycle](../../../../.agents/rules/git-lifecycle.md), including its join lock.
  - Read the [commit policy](../../../../.agents/rules/git-commits.md) before committing.
- Verify the exact target before changing anything. Safe, bounded, provider-free local experiments are already allowed ([work authority](../../../../.agents/rules/work-authority.md)).
- Report evidence exactly: PASS, FAIL and NOT RUN are different claims, and so are source integration and owner acceptance.

## Documents describe the current state

Edit the sentence, table or test that owns a fact, in place, and delete what it replaces. Git is the history. Never add override appendices, supersession banners or correction files. Keep evidence receipts only as evidence ([documentation](../../../../.agents/rules/documentation.md)).

## What to load for your task

Load only what the task needs. This file is the only one always loaded.

| Task                                                  | Read                                                                                                                                                                                                                                                               |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Any code placement, new folder, package or dependency | [Architecture laws](../../../../.agents/rules/architecture-boundaries.md), then the one matching stack file: [web](../../../../.agents/rules/stack-web.md), [data](../../../../.agents/rules/stack-data.md) or [server](../../../../.agents/rules/stack-server.md) |
| Writing code or tests                                 | [Code quality](../../../../.agents/rules/code-quality.md), [verification](../../../../.agents/rules/verification.md)                                                                                                                                               |
| Design of a material capability                       | [Design method](../../../../.agents/rules/target-driven-renewal.md); [professional knowledge](../../../../.agents/knowledge/README.md) for the decision at hand                                                                                                    |
| Planning or coordinating delegated construction       | [Planning](../../../../.agents/references/planner-investigation-standard.md), [Git lifecycle](../../../../.agents/rules/git-lifecycle.md)                                                                                                                          |
| Review                                                | [Review policy](../../../../.agents/rules/review-policy.md)                                                                                                                                                                                                        |
| Selecting work or unclear authority                   | [Work authority](../../../../.agents/rules/work-authority.md), [QUEUE](../../../../work/QUEUE.md)                                                                                                                                                                  |
| Operations, bootstrap, infrastructure                 | [Fresh-clone runbook](../../../../docs/runbooks/fresh-clone-bootstrap.md), [development runbook](../../../../docs/runbooks/development.md), [work authority](../../../../.agents/rules/work-authority.md#resource-authority-and-live-operations)                   |
| Coding-agent harness                                  | [Harness](../../../../.agents/HARNESS.md)                                                                                                                                                                                                                          |

Client specifics: [Claude](../../../../CLAUDE.md), [ChatGPT](../../../../CHATGPT.md), [Cursor](../../../../.cursor/MODEL-POLICY.md). Orientation for people: [workflow](../../../../WORKFLOW.md), [engineering tour](../../../../ENGINEERING.md).
