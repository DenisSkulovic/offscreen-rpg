# Review checks, footprint, test priority and parallel construction (2026-12-08)

**Owner direction:** reviewers look for legacy code (related or found along the way), what each design and plan does with replaced code, expected and actual lines in and out for code and documentation, whether tests are too few, too many or noisy, documentation edited in place, archived work and justified package placement. Plan for fast, parallel construction with tests and checks at the end. Happy paths are critical, realistic failures high, the rest recorded and deferred. Three reviews (design, plan, construction) are required; more needs justification. Reason given: Wave VI moved slowly until replanned for parallel construction with checks last.

**Done:** review policy owns what every review checks; verification owns build and test priority; dispatch rules no longer limit a Change to two workers; Change template records replaced code and footprint; new `pnpm repo:footprint`.

**Open, owner to decide:** the Claude Code launch experiment still caps concurrent subagents at three; the compact direct route still has one review (of the diff).

**Observed line counts at `43fc9acbc`:** all test files about 157k lines against about 64k lines of non-test TypeScript; within `apps/` and `packages/` about 83k test lines against 63k TypeScript.

**Evidence:** footprint script linted and run against `HEAD` and `HEAD~5`; work-selection and maintenance tests 24 passed. `wiki:health` fails with broken links, including to `research/` and `evidence/`, which are absent from this checkout.
