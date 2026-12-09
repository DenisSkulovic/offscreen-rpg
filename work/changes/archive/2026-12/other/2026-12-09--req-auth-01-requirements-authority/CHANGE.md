# REQ-AUTH-01 | Requirements are the authority

**State:** Done (2026-12-10). Owner directed the join to `main`. Independent review was **not** performed. Squash-joined to `main`; the landed SHA is recorded in the closure commit.
**Kind:** `documentation` (harness instructions).
**Class:** Requirements evolution of the coding-agent instructions. Game product and technical contracts are unchanged.
**Candidate:** `0cda2eb542b2bf9c620aed2254ec420144f6177d` on `change/req-auth-01-requirements-authority`, based on `main` `d451115475a97449c3948ff8f68ba9356891cf6d`.

## Outcome

A fresh agent that loads `AGENTS.md` meets one binding law before the ordinary startup list: product and technical requirements are the normative authority, and code is an artifact. The lifecycle instructions that used to permit specifying after implementation, deferring promotion, or starting a worker on the mechanism are corrected in place. No new form, review stage, mechanical docs-diff gate or second specification system.

## Authority and baseline

- **Product:** unchanged. No player-facing promise is in scope.
- **Technical:** unchanged. No runtime guarantee is in scope. Package requirement sets were not remediated.
- **Owner:** 2026-12-09, implement the law. 2026-12-10, join it to `main` without waiting for the independent confirmation that the candidate handoff had named.

## Planned specification and implementation delta | planned-impact.v1

| Plane | Selected authority and exact change/no-op | Related documents/maps to inspect | Evidence/decision |
| --- | --- | --- | --- |
| Product | unchanged because no player-facing promise is edited | `docs/product/` not in the diff | owner direction limited the Change to agent instructions |
| Technical | unchanged because no runtime contract is edited | `docs/technical/` not in the diff | same bound |
| Code | unchanged because no executable game or tool behavior is edited | instruction files in the commit | source inspection of the instruction diff |
| Related | changed: `AGENTS.md` requirements law and the lifecycle owners that allowed requirements to lag the code | harness adapters that told a worker to read the mechanism first | link check on the edited files; fresh-session activation NOT RUN |

## Reconciliation

| Claim | Authority | Delta | Evidence |
| --- | --- | --- | --- |
| Requirements are the authority and code is an artifact | `AGENTS.md` | changed: the law is the first engineering section | the section is in the candidate |
| Specification before construction; missed promotion is a failure | `documentation.md`, `REPOSITORY-STRUCTURE.md`, design method | changed: the deferrals are removed | those sentences no longer permit a later touch |
| Material requirements drift blocks | `review-policy.md`, readiness, join | changed: High, and the join stops | the severity row and the join stop |
| Worker reads requirements before the mechanism | task card, implementation prompts | changed | the worker step order |
| Game product and technical contracts | `docs/product/`, `docs/technical/` | unchanged | those trees are not in the diff |

## Proof

- **PASS:** Remark on the edited instruction files, no new link findings.
- **FAIL, pre-existing:** full-repo `docs:links` still reports 10 warnings on `main` (`Denis_stuff_dont_delete` and one heading). None are in this diff.
- **NOT RUN:** fresh Claude Code, Cursor, Codex and delegated-worker sessions. Reading the new section is not evidence that a fresh agent reasons from it.
- **NOT RUN:** independent review. The owner ordered the join anyway.

## Handoff

Do not start package-wide requirements remediation from this packet. The law is the instruction. Repairing stale package requirement sets is separate work.
