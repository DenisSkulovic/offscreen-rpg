# WVW | WVW-02 and WVW-04 constructed and joined on the construction target

**Owner commission (2026-12-06):** WVW-02 (search, history, provider grep) and WVW-04 (Stories) for construction, plus the clarification that Stories creation be composable inside a caller-owned transaction. Coordinator: Sonnet; Sonnet implementer workers; no Opus. Decision state: **Owner direction**.

**Built.**

- **WVW-04** joined `566e8972b`: `@offscreen/stories` (five tables, migration 0004, `createStoryInTransaction` as the single creation path with `createStory` as wrapper, throwing `StoryCreationRefused` out of a savepoint, `(actor, action, key)` receipts with exact canonical intent text, JSON-literal premise TEXT up to 24,000 UTF-16 units including NUL, participant fence, last-admin protection). Native 19/19.
- **WVW-02** joined `de2731304` (+ lint fix `c00aabe57`): passage-level `searchDocuments`, `rankWorkingBodies`, `documentHistory` and bounded provider `grep`. Native RET-Q1 15, RET-Q3 73, RET-Q2 measured; performance targets met on 5,001 documents plus an 8.3 MB body.

**Corrections found in construction.** The coordinator briefed the Story premise bound as 4,000; the Wave VI coordinator showed the accepted contract is 24,000 and it was fixed before join. Review found uppercase UUID masks failing open, text carried through the grep page window and the classic exponential regex shapes; fixed, though bounded JavaScript matching time is not established (open). Native tests found a statement timeout aborting the read transaction (savepoint) and an emoji pattern narrower in PostgreSQL than JavaScript.

**Open.**

- Mastra 1.82.0 `grep?()` cannot carry `incomplete`, and its workspace tool answers a native grep error with its own host walk (60 s budget, 1,000-match cap, partial notice only in summary text): a design decision for how the writer tool surface reports an incomplete scan; a supported `hooks.beforeToolCall` short-circuit exists.
- F2 (claim-then-complete creation receipt) and F4 (`readStoryCreation`) are proposals (OD-W6-1), not applied.
- Migration 0004 ends with a runtime least-privilege tail not listed in the packet.
- Three Wave VI design files link to the old open WVW-03/04 packet paths.
- NOT RUN: WVW-09 joint proof, Temporal tests, group acceptance, true OS-cache-cold performance.
