# Cursor model-budget policy

**Scope:** this policy applies only when the Cursor client is selected. It is not a universal model allowlist. Do not weaken the allowlist or rename executable model identifiers. Engineering roles, readiness, acceptance and Git integration stay in [AGENTS.md](../AGENTS.md), [subtasks](../.agents/references/planning.md#subtasks) and [coordination](../.agents/references/coordination.md).

**Status:** the owner's operational policy for this client, not product architecture. Measure quality and billing before claiming savings.

## What Cursor is responsible for

When Cursor is the implementation client, its coordinator and developers do the developer's work: the selected design, specified deterministic proof tools, focused unit and contract tests, changed-file quality checks, proportionate cheap local integration checks, and a coherent verification record. Heavy verification stays with the test lead and the owner: broad builds and suites, infrastructure lifecycle and fault recovery, multi-service, browser and end-to-end exercises, release upgrades, and long or costly probes. The tech lead specifies the exact commands, target, prerequisites, expected outcomes, timeouts, stop and cleanup, and evidence. The owner runs that authorized batch and the tech lead interprets it. No heavy acceptance in Cursor unless the owner explicitly delegates that named proof. Elapsed time is not a reason to skip an essential focused negative test.

The tech lead settles the subtask before dispatch: outcome, bounded mechanism, starting points and callers, the requirements it serves, concurrent-write boundaries, any consequential algorithm in full, expected tests and what disappears. A Cursor developer reads those requirement headings first, then the whole mechanism, and chooses the implementation inside it, keeps the [structure gate](../.agents/project/PROJECT.md#commands) green, and does not invent consequential semantics or run a broad investigation. If novel reasoning is unavoidable, stop and return it to the tech lead before paying Cursor to explore. **No automatic upgrade.**

## Only permitted model variants

| Route           | Explicit configured model          | Decision                                                                                                                                                                                                                                                                                                                                                                     |
| --------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A UTILITY**   | auto                               | Bounded low-reasoning utility mission used chiefly to keep mechanical or repetitive context out of the coordinator: Git reconnaissance, status and diff collection, deterministic file and link sweeps, repetitive pre-specified documentation edits, exact command sequences and factual record gathering. No architecture or product decisions and no ambiguous diagnosis. |
| **C DEFAULT**   | composer-2.5[fast=false]           | Coordinator; substantive PATCH and INVESTIGATE; one subtask; source-grounded SQL, Temporal, auth and state edits **when the subtask supplies the consequential algorithm, constraints and tests in full**.                                                                                                                                                                   |
| **L EXCEPTION** | grok-4.6[effort=low,fast=false]    | Owner explicitly authorizes one named bounded task **after** C failed for a documented reason, or the tech lead identified an irreducible, justified implementation uncertainty.                                                                                                                                                                                             |
| **M EXCEPTION** | grok-4.6[effort=medium,fast=false] | Owner explicitly authorizes a specified correctness-sensitive novel diagnosis or independent adversarial review after the tech lead's investigation, or C and L are demonstrably insufficient. Never the ordinary implementation default.                                                                                                                                    |

**Composer 2.5 Standard is the normal coordinator and the normal developer. Auto is only the A UTILITY route. Expensive Grok execution is an exceptional, explicitly owner-approved route.**

Never use Grok 4.7, Grok High or XHigh, Fast, Inherit, unlisted models, silent substitution or automatic effort escalation. Using Auto for substantive implementation, design or open-ended diagnosis is a policy violation. **Grok remains on the subagent allowlist because there are legitimate exceptions. The hook cannot confirm an owner approval from the fields it currently sees.** A successful guard invocation proves the model is on the allowlist, **not** that the policy justified it. A dispatch record must state the exception approval and the actual model, or it is a policy violation.

**The coordinator model is selected manually in Cursor.** Repository files and the subagentStart hook cannot change the parent model dropdown or constrain internal calls that do not invoke the hook. The coordinator must start as Composer 2.5 Standard where Cursor supports it. If that variant is unavailable, report the limitation before launching an expensive session. Built-in Explore is pinned to Composer 2.5 Standard or is not used. Built-in and custom agent routing must not silently circumvent this policy. Agents whose metadata says `inherit` must not be auto-routed onto an unknown profile.

## How this client dispatches

Follow the shared [dispatcher contract](../.agents/references/coordination.md#before-dispatch) and the portable [subtask format](../.agents/references/planning.md#subtasks). Cursor adds only the model choice:

- The coordinator is Composer 2.5 Standard, Fast off.
- The first substantive PATCH goes to the Composer `developer`. A truly trivial, locally obvious edit may stay with the coordinator. Do not chain substantive direct implementations.
- A noisy mechanical chore goes to the Auto utility worker. The coordinator consumes the compact report.
- An evidence runner is optional. It is not a second mandatory agent for every patch.
- On a material mismatch, stop with one concrete file, symbol and error. The tech lead refreshes the issue. Do not pay Grok to rediscover a stale handoff.

Cursor dispatch metadata, kept beside the portable subtask and not inside it:

```text
MODEL=Composer 2.5 Standard
DEPTH=PATCH
```

Record the actual selected model and speed, or say they are unverified. Record Cursor tokens and charge only when the usage surface actually shows them. Do not fabricate costs. This policy and the hook test do not prove billing enforcement.

## Subagent roster (pin actual file metadata)

| Role                     | Normal model                       | Scope                                                                                               |
| ------------------------ | ---------------------------------- | --------------------------------------------------------------------------------------------------- |
| utility-worker           | **Auto**                           | Cheap context-isolation worker for bounded deterministic chores. Stop on ambiguity.                 |
| developer                | **Composer 2.5 Standard**          | Default code patch, including a small contract, SQL or worker slice with an exact design and tests. |
| economical-researcher    | **Composer 2.5 Standard**          | Narrow lookup when an unresolved question really requires the live workspace.                       |
| evidence-runner          | **Composer 2.5 Standard**          | Run the exact authorized command and return a factual verification record. Do not edit or fix.      |
| documentation-integrator | **Composer 2.5 Standard**          | Update approved specifications, links and issue status with named owners.                           |
| failure-localizer        | **Composer 2.5 Standard**          | One failing stack or result, one root cause and a proposed correction. No code.                     |
| design-reviewer          | **Composer 2.5 Standard**          | Read-only critique of a design before planning. Does not replace a required independent review.     |
| test-strategist          | **Composer 2.5 Standard**          | Read-only risk-based test matrix before test code is written.                                       |
| careful-engineer         | Grok 4.6 Medium **exception only** | A named, owner-authorized high-risk implementation or diagnosis.                                    |
| boundary-reviewer        | Grok 4.6 Medium **exception only** | A named independent adversarial diff review. Not mandatory per issue.                               |

## Execution depth is not model price

- **VERIFY:** execute the exact named safe command or fixture and report pass, fail or NOT-RUN and side effects. Composer 2.5 Standard for normal and high-risk verification. An approved database and a clean test environment make a command safe. The model name does not.
- **PATCH:** implement one subtask with settled behavior and expected tests. Composer 2.5 Standard for low-risk and complicated domains alike, when the task is actually bounded and precise.
- **INVESTIGATE:** only when the live environment can answer a narrow question the tech lead cannot inspect. Composer 2.5 Standard. If the question needs architecture reasoning, return it to the tech lead.

Model selection is not a proxy for safety. Precondition gates, resource authority, test-database scope and stop rules apply to every model.

## Guard, manual settings and what they do not prove

- [Guard](hooks/model-budget-guard.ts) permits Auto for the A UTILITY route and Composer 2.5 Standard for normal substantive children. It permits Grok 4.6 Low and Medium Standard only when the hook process has `AGENTS_CURSOR_ALLOW_GROK=owner-approved` after the owner approves a named exceptional task. That flag is an opt-in convenience, not cryptographic approval, and it cannot prove what the parent model picker or the billing system used. Never commit secrets or leave a blanket opt-in permanently enabled.
- The guard fails closed on an ambiguous model or speed. [Guard tests](hooks/model-budget-guard.test.ts) validate input parsing. They do not prove Cursor billing or fallback behavior.
- Do not run the coordinator on Auto. The hook sees `subagentStart`, not every in-product model use. Inspect dispatch records and the usage dashboard for the billed variant.
- If a cheap attempt causes retries, extra context, missed tests or owner correction, report the total spend including rework.

**Principle:** the tech lead spends the reasoning. Cursor spends the editing and test tokens on the models above. The cheapest durable result is the one that is correct and does not need to be written twice.
