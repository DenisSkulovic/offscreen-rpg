# Session notes

Short-lived continuity for coding-agent handoffs. Promote durable decisions to product/technical/ADR owners; do not accumulate chat transcripts as permanent docs.

**Write here:** new immutable episode files under [`entries/`](entries/) (see [session policy](../../.agents/rules/session-minutes.md)). Do not update this guide to list each new day or episode. Legacy daily files remain valid historical input, not a shared writer target for new work.

```bash
python3 scripts/repo-tools/session-notes.py list
python3 scripts/repo-tools/session-notes.py read
python3 scripts/repo-tools/session-notes.py read --date 2026-12-01 --scope d04
```

The reader resolves one committed Git revision (default HEAD) and lists/reads matching entries without changing the checkout. `read` without a date selects the latest matching day. `--ref` selects a branch or commit. Legacy and partitioned entries coexist; deterministic path order is not a chronology. Uncommitted work and other branches are not implied. For GitHub-only access, list `work/sessions/entries/` and the relevant day, and check a same-date legacy file separately.

## Historical date index (not maintained for new episodes)

| Date | Focus |
| --- | --- |
| 2026-12-01 | Previous index recorded D08 E1 final construction readiness; explicit commission separate. Legacy daily path was not present at the cutover baseline; preserve any independently retained notes. |
| [2026-11-30](2026-11-30.md) | NEXT-E1 bounded source acceptance and archive (native incomplete, C2 open); FPC-D01 E1 final readiness persisted; source commission separate; API Foundation E1: all 18 Changes joined, source acceptance; native qualification deferred; DER-E1 native activation recovery, warm reuse and bounded owner acceptance (native certification deferred) |
| [2026-11-30](2026-11-30.md) | FPC-D02 Library and Workbench: readiness-02 reconciled, implementation target recorded, LIB-E1-01–03 source commission; NEXT-E1 bounded source acceptance and archive (native incomplete, C2 open); FPC-D01 E1 final readiness persisted; source commission separate; API Foundation E1: all 18 Changes joined, source acceptance; native qualification deferred; DER-E1 native activation recovery, warm reuse and bounded owner acceptance (native certification deferred) |
| [2026-12-01](2026-12-01.md) | D03 final source acceptance blocked (IF21/22 proposed; qualification held) |
| [2026-11-30](2026-11-30.md) | FPC-D01 E1 final readiness persisted; source commission separate; API Foundation E1: all 18 Changes joined, source acceptance; native qualification deferred |
| [2026-11-29](2026-11-29.md) | API Foundation E1 final independent packet readiness, commission still pending |
| [2026-11-22](2026-11-22.md) | Retrospective Storyteller Workshop gym brainstorming: current/future waves, human code ownership, agent/Temporal inspection, centwise evaluations, typed policies, Chamber and Admin governance; owner ideas vs proposed packets distinguished |
| [2026-11-21](2026-11-21.md) | CQ01 staff-session freshness archived onto the undertaking branch |
| [2026-11-17](2026-11-17.md) | Phase 0 player-experience research, design ownership and promotion boundaries |
| [2026-11-16](2026-11-16.md) | DOC01 P6 G1–G3 / G2 partial |

Minutes for 2026-11-11 through 2026-11-15 were conversation notes. They left HEAD on 2026-11-16. Recover one with `git show 69ac3c5682007d647dac2eae24eb43f6afe14930:work/sessions/legacy-minutes/<date>.md`. They are not product law.
