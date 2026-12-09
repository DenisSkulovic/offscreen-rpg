# Story Play | requirements focused correction

2026-12-09. Follows the [consolidation entry](story-play--requirements-consolidation--d518e45fa9de4fdea30710c7ffb8ad1f.md). ChatGPT reviewed candidate `6c7d95ee659ca7ca15666ae947bc7f7e5c1b866c` and returned **REVISE, focused correction**. Scope, ownership and structure were accepted at initial resolution.

Decisions applied (ChatGPT, as requirements decision-maker, subject to owner authority):

- The development hold is required for authorized development users in both live and scripted execution. The current live refusal is recorded as a README realization gap. No source change.
- Usage concurrency restrictions are current Usage policy, not Story Play requirements. OD-W6-10 stays with Usage.
- The unused `maxDirectionBytes` and `maxProfileBytes` are retirement candidates, pending an exact consumer census.
- Erasure semantics are kept. External invocation authority stays unresolved with the player-data lifecycle owner and Collections.

Findings corrected:

- H01: model-input capture before dispatch is required, not best effort.
- H02: a new admission needs a current quote, but exact receipt replay does not.
- H03: launch non-admission is reported only when conclusively verified. `certainAfter` is the earliest time verification can be attempted. The database preconditions are left to the database owner.
- H04: `WRITER_EXECUTION` step bounds were added as policy, and cutoffs never establish clearance.
- H05: committed erasure fences fresh writer work, and erasure does not promise immediate physical deletion.
- M01: `vision.md` now names the selected recovery mechanism.

The candidate-status preamble was removed from REQUIREMENTS.md.

Open, for coordination: the database owner needs to state the operating preconditions that the CONVERGENCE §2.2 proof relies on. Today no database technical owner states them.

Not run: runtime suites. Do not join to main before ChatGPT accepts the correction.
