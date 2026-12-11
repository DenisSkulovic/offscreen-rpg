# Wave VI | ratification readiness and counterpart reviews

**Scope:** Wave VI central design coordination (Claude Code), worktree `../offscreen-rpg-w6`, branch `design/wave-vi-current-state`, from `main` `6dc15eb94`. Wave V construction (WVW-10) proceeds separately and was not touched.

**Owner input.** Continue Wave VI design to ratification, then construction planning, so Wave VI construction follows Wave V without idle time. A ChatGPT brief was relayed: refresh the baselines; reuse defended verdicts A–D with only a focused impact re-review; resolve counterpart obligations; reconcile stale status; prepare the scope-bound ratification briefing; packets after ratification. OD-W6-10 stays with the owner, with neither option presumed. No construction dispatch, paid calls, deployment or main integration.

**Actions** (commits on the design branch, pushed; not merged to main):

- `185d238ce`: standing, gates and references reconciled (OD-W6-3/9 and DUR-INV-1 no longer shown pending); the focused storage review of `3729c7ec8` recorded.
- Four fresh-context reviews against source at `26a3e2d2f`:
  - Usage/Entitlements: accept with conditions, 3 High.
  - Models/Agents: accept with conditions.
  - Storyteller/Stories/Collections: accept with conditions, 2 High.
  - Storage/security impact: narrow revise, no High.
- `9b77a939d`: corrections applied in place, plus WVW-08 T05a (Collections exact managed-edition reads).
- Focused verification of the correction delta returned REVISE with 2 High; fixed at `2a13b78ba`.

**Decisive findings.**

- Usage lanes are single-flight (canon L31 and a unique index), so an id-less paid attempt blocks the lane for every user. Without unique provider evidence or affirmative nonexecution proof it can block indefinitely; a named operator runbook is required before funded activation.
- **OD-W6-10 is reframed: Proposed, defer.** Option B gives nothing while lanes are single-flight. Keep A and decide with a future Usage lane-concurrency selection.
- Lane concurrency is the real production throughput limit (about 0.05–0.5 sends/s per lane). **Open:** raised to the owner, not adopted.
- The sponsored allowance is an ordinary `publish_policy` account lifetime rule; no new Usage rule type.
- Fork and Collections withdrawal are outside Wave V/VI scope and owned by future Changes.

**Briefing:** published as a private artifact, "Wave VI Ratification Briefing". It requests scope-bound ratification at `2a13b78ba` plus canonical edits on ratification: the security canon OD-W6-3 exception, CF-8 HTTP/identity cleanup, and Usage canon (composed transactions, single-flight lane, task wording).

**Tests:** none run. Review evidence is source inspection only; native proof is NOT RUN.

**Next:**

- Await the owner's ratification decision. Do not presume it.
- On approval: land the canonical edits and merge the design branch.
- Then plan W6-01..W6-10 packets with readiness review.
- WVW-08 T05a needs focused packet review before the WVW-07/08/09 commission.
