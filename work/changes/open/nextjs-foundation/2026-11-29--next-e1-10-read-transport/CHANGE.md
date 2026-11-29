# NEXT-E1-10 | Player reads, Query options and native SSE

**State:** READY per [readiness-02](../committee/readiness-02.md) (H01–H04 closed); commissioned 2026-11-29 (owner batch NEXT-E1-01..20). **Base:** `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; accepted architecture `20e2d731ad6f34e885cb6983af3d047a672db576`, owner ratification 2026-11-29. Target `implementation/nextjs-foundation` (created from main `59c1e2cb8`); separate `change/next-e1-10-read-transport` worktree. [Group dependency/custody](../README.md). Requires: 08/09. No task selected or commissioned. One parent, serial T-IDs; no paid calls, install, protected data writes, live Kubernetes/Docker or disposable DB reset without separate owner permission. Preserve unrelated work; stop on actual material contract drift. No new product decisions.

## Outcome and scope

Migrate exact read leaves and preserve query keys/pagination/schema; capture owner in query/read closures. SSE uses only guarded tag query.

## Planned impact | planned-impact.v1

| Plane | Disposition |
| --- | --- |
| Product | Unchanged: existing compatibility capabilities only; no E2–E5 or new provider/spend authority. |
| Technical | Realize accepted E1 canonical clauses; preserve original F1–F15 and legacy contracts, no semantic redesign. |
| Code | Changed only by explicit T-ID write inventory. |
| Related | Source maps and proof/realization claims updated only after actual results; preserve E4/Worker/API/dev custody. |

[Tasks](TASKS.md) · [Source map](SOURCE-MAP.md) · [Proof](PROOF.md). Parent joins once and records exact SHA/diff/checks or NOT RUN; no per-child broad repo audit. On unexpected caller or missing native premise, stop affected scope and return concrete evidence to planner, not widen contract.
