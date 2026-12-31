---
name: harness-audit
description: 'Use when the coding-agent harness misbehaves or costs too much: AGENTS.md, client adapters, rules, skills, context loading, sessions and handoffs. Not for an AI that is part of the product, or for product code.'
---

# Harness audit

Use for a coding-agent setup problem or an expensive or failing agent session. Never use it for tuning an AI that is part of the product, or for its model costs. [HARNESS.md](../../HARNESS.md) owns what each client loads, the context budget and the sources this setup follows.

1. **State one observed problem**, with its evidence. Examples:
   - a duplicated always-on instruction;
   - a skill that triggers wrongly;
   - missing professional knowledge;
   - wrong routing to a specification;
   - repeated reads or a stale document;
   - an expensive session or handoff.

   Unknown token or cost figures stay unknown.

2. **Check what actually loads, versus what is merely discoverable.** Look at:
   - `AGENTS.md` and the `CLAUDE.md` import;
   - Cursor `alwaysApply`, description and glob settings;
   - `.agents/skills` and the `.claude/skills` adapters.

   Record unknowns about client versions; do not invent behavior.

3. **Classify the cost.** It is one of:
   - startup instructions;
   - unnecessary investigation;
   - accumulated conversation history;
   - a cross-client handoff;
   - rework from defects.

   A deep investigation that was needed is not waste.

4. **Compare at least two fixes: keep as is, or make one targeted change.** Typical targeted changes:
   - a smaller always-on entry;
   - a better skill trigger;
   - heading or symbol pointers;
   - a fresh context per task;
   - a better-bounded subtask;
   - fewer redundant reviewers;
   - a deterministic test.

   Recommend at most three, ranked, with their risks. Never impose a read budget that prevents correctness.

5. **Edit only the smallest harness file that owns the problem.** Never touch product code, the prompts of the product, billing or product intent without separate scope. Add a skill only for a distinct trigger with real procedure.
6. **Validate.** Check paths and frontmatter, and show what becomes always-on versus conditional. Give a real-client check that proves discovery. Static Markdown checks prove neither cost nor behavior.

Deliver: `problem and evidence | cause | change made or proposed | before/after loading | unverified client behavior | one measurement to confirm or refute`. A wrong product design goes to `design-review`; needed code changes go to a separate issue.
