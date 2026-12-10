# Story Play | SP-CONT-01 content simplification

2026-12-10. Compact direct Change commissioned by the ChatGPT coordinator. Built in worktree `offscreen-rpg-sp-cont-01`, branch `change/sp-cont-01-content-simplification`, from `main` `edc476c39`. Requirements unchanged.

`readUnerasedTexts` has two tracked consumers (compose-mission active drafts, grep `matchContent`), so it was retained. Strict and tolerant reads now share one grouped reconstruction (one recursive statement, no exception-driven reread). `putContent` returns an existing digest that needs no class upgrade right after the tombstone check. Focused native content and erasure suites 24/24 PASS on a disposable PostgreSQL container; typecheck, structure gate (after prune) and diff check PASS. Temporal/gameplay qualification NOT RUN. Candidate published for independent built-result review; not joined. See the [Change record](../../../changes/open/sp-cont-01-content-simplification/CHANGE.md).
