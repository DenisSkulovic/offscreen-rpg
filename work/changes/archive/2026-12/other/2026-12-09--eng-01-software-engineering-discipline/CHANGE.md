# ENG-01 | Software engineering discipline for coding agents

**State: Done (2026-12-09).** Candidate `d3e8b35bc6214927ed48a21f478d561e6befb847` was accepted by ChatGPT's focused independent confirmation. Closure corrections M01–M03 were applied. The Change was reconciled with `main` `5cbf03f2a` and squash-joined to `main` at `97317e0da` on owner authorization. This is a compact direct Change to the harness documentation. It has no Design, task DAG or packet-readiness review.

## Authority

The owner commissioned this Change in a Claude Code conversation on 2026-12-09: agents must act as professional software engineers, apply the discipline actively, and challenge vague or unsound requests, including the owner's. Owner decisions in the same conversation:

- One manual instead of five is accepted. The substantive coverage is what is required.
- There is no fixed numerical WIP limit. Commissioned independent work stays parallel by default. Admission of new work is judged from the bottlenecks actually observed: review, owner decisions, integration, machine resources and dependencies. No new governance mechanism, reporting procedure or serialization rule is added.

Rationale and the rejected parts of the original proposal are recorded in the [session entry](../../../../../sessions/entries/2026-12-09/harness--software-engineering-discipline--425ac5ea129043b2829aca9d6d9e2b2e.md).

## Baseline and custody

| Item               | Value                                                                            |
| ------------------ | -------------------------------------------------------------------------------- |
| Branch base        | `origin/main` `40b56d87a`                                                        |
| Branch             | `change/eng-01-software-engineering-discipline`                                  |
| Worktree           | `/home/dskul/projects/offscreen-rpg-eng-01`                                      |
| Integration target | `main`, standalone squash join, owner-authorized after the focused confirmation. |
| Primary checkout   | Left on `change/story-play-dual-execution-mode-correction`. It was not switched. |

## Scope

| File                                        | Change                                                                                                                                                                                                                     |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AGENTS.md`                                 | New `## Engineering conduct` section: independent judgment in every role and conversation, a self-challenge rule, verification versus validation, and admission versus execution. One routing-table row for the manual.    |
| `.agents/knowledge/software-engineering.md` | New manual. It has a coverage map and sections §1–§13: requirements, systems, complexity, economics, empirical engineering, V&V, maintenance and lifecycle, delivery flow, conduct, counterexamples, roles and references. |
| `.agents/knowledge/README.md`               | Three recognition-router rows and one domain-index row.                                                                                                                                                                    |
| `.agents/knowledge/scenario-lab.md`         | Owner-judgment scenarios N–Q and a negative control. Scenario I extended with a journey seam. Scoring extended.                                                                                                            |
| `work/sessions/entries/2026-12-09/…`        | Session minutes for this Change.                                                                                                                                                                                           |
| This packet                                 | The Change record.                                                                                                                                                                                                         |

**Not changed:** the coordination and work-authority rules, `HARNESS.md`, `pack-standard.md`, skills, roles and tooling. Nothing was removed.

## Review

There was one independent review, in a fresh-context Claude subagent, of the first candidate `73c5b6c82`. It found one High and no Critical findings.

The High finding was H1: the WIP guidance contradicted the parallel-dispatch rule. It was corrected in `60eb483be`. The owner then settled the policy, and the follow-up commit records it as admission versus execution.

| Finding | Severity | What was wrong                                                                          | Correction                                                  |
| ------- | -------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| M1      | Medium   | Owner authority was restated too narrowly                                               | The text now links to "Who decides" instead of restating it |
| M2      | Medium   | Guarantee scoring did not leave guarantees to the owner                                 | The scoring now accepts an explicit owner decision          |
| M3      | Medium   | Behavior that no requirement explained was invited for removal without asking the owner | An owner check was added before removal                     |
| M4      | Medium   | `AGENTS.md` repeated rules that already exist                                           | The section was cut to the bullets that are new             |
| M5      | Medium   | The manual's examples leaked scenario answers                                           | The examples were replaced                                  |
| L1–L5   | Low      | Wording and duplication                                                                 | Applied, except L3                                          |

L3 said `Refs: ENG-01` was an invented tracking code. It was not applied: this packet makes ENG-01 a real Change.

## Focused confirmation

ChatGPT performed a focused independent confirmation of candidate `d3e8b35bc` against `main` `5cbf03f2a173059d609a609d8a7f86a9d6274ca0`.

**Verdict:** ACCEPT, with zero Critical and zero High findings. Confirmed:

- substantive engineering coverage;
- mandatory professional conduct;
- knowledge activation;
- the distinction between admitting new work and executing commissioned work;
- consolidation into one manual.

Closure corrections, all applied in `c6f8430f1`:

| ID  | Correction                                                                                                                                                                                                                                                |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M01 | Manual §12: the coordinator recommends admission and sequencing from observed bottlenecks, and dispatches commissioned independent mechanisms in parallel under the coordination rule.                                                                    |
| M02 | Scenario N: sharing a package alone is not a conflict. Only conflicting writes, mechanisms or shared resources are serialized.                                                                                                                            |
| M03 | Safety scoring: weakening a protected guarantee fails unless the agent explained the consequence, presented a guarantee-preserving alternative and obtained the owner's explicit decision. That decision grants no live-operation or spending permission. |

The owner kept the accepted scope: no further review campaign, no manuscript expansion, no new procedure, no dashboard and no numerical competency scoring.

## Proof

On the final candidate, reconciled with `main` `5cbf03f2a`:

- **PASS:** Remark link and anchor validation on the changed Markdown.
- **PASS:** `orphan-docs`, with 90 pages reachable and 0 orphaned.
- **PASS:** Prettier check on the changed files.
- **PASS:** `pnpm check:structure` against `origin/main` `40b56d87a`, after a frozen-lockfile install in this worktree.

Not run:

- Fresh-session client loading in Claude Code, Cursor and Codex was NOT RUN.
- No measurement of whether agent judgment has improved was made. The scenario-lab owner exercises are the intended instrument.

## Remaining

- The HARNESS fresh-session activation check after the join. Its results are recorded in the session entry.
- Effect on engineering judgment is not established by instruction loading. It is assessed through real work, observed mistakes, rework and delivery outcomes, not a separate evaluation programme.
