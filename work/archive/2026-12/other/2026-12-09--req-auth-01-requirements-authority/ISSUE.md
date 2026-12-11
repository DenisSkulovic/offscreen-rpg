# REQ-AUTH-01 | Requirements are the authority

**State:** Done (2026-12-10). Owner directed the join to `main`. Independent review was **not** performed. Squash-joined to `main` at `cef7dca27`.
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

| Plane     | Selected authority and exact change/no-op                                                                | Related documents/maps to inspect                               | Evidence/decision                                                |
| --------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------- |
| Product   | unchanged because no player-facing promise is edited                                                     | `docs/product/` not in the diff                                 | owner direction limited the Change to agent instructions         |
| Technical | unchanged because no runtime contract is edited                                                          | `docs/technical/` not in the diff                               | same bound                                                       |
| Code      | unchanged because no executable game or tool behavior is edited                                          | instruction files in the commit                                 | source inspection of the instruction diff                        |
| Related   | changed: `AGENTS.md` requirements law and the lifecycle owners that allowed requirements to lag the code | harness adapters that told a worker to read the mechanism first | link check on the edited files; fresh-session activation NOT RUN |

## Reconciliation

| Claim                                                            | Authority                                                    | Delta                                             | Evidence                                       |
| ---------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------- | ---------------------------------------------- |
| Requirements are the authority and code is an artifact           | `AGENTS.md`                                                  | changed: the law is the first engineering section | the section is in the candidate                |
| Specification before construction; missed promotion is a failure | `documentation.md`, `REPOSITORY-STRUCTURE.md`, design method | changed: the deferrals are removed                | those sentences no longer permit a later touch |
| Material requirements drift blocks                               | `review-policy.md`, readiness, join                          | changed: High, and the join stops                 | the severity row and the join stop             |
| Worker reads requirements before the mechanism                   | task card, implementation prompts                            | changed                                           | the worker step order                          |
| Game product and technical contracts                             | `docs/product/`, `docs/technical/`                           | unchanged                                         | those trees are not in the diff                |

## Proof

- **PASS:** Remark on the edited instruction files, no new link findings.
- **FAIL, pre-existing:** full-repo `docs:links` still reports 10 warnings on `main` (`Denis_stuff_dont_delete` and one heading). None are in this diff.
- **NOT RUN:** fresh Claude Code, Cursor, Codex and delegated-worker sessions. Reading the new section is not evidence that a fresh agent reasons from it.
- **NOT RUN:** independent review. The owner ordered the join anyway.

## Handoff

Do not start package-wide requirements remediation from this packet. The law is the instruction. Repairing stale package requirement sets is separate work.

## Post-integration confirmation

ChatGPT independently reviewed landed `main` `85646f234fd0219d0a4103104bb1c6c72b24fb8c` and instruction commit `cef7dca270b863b1bdf3adfcc1ce6ab92c0f8e1b` on 2026-12-10, after the join. The substantive requirements law and its propagation through planning, construction, review, integration and the client adapters are accepted. Preserve them.

Independent review was not performed before the original join. That fact stands. This confirmation does not rewrite it.

Three instruction defects were accepted for correction, without weakening the law. They landed on main at `c1cf035f7`:

1. In the design method's governing rule, construction was step 7 and promotion was step 8. Promotion now comes before construction. Realization and evidence reconciliation follow construction.
2. Scenario R1 told the agent to stop wherever requirements and code contradict. A sound, authoritative requirement contradicted by code is an implementation defect to correct within scope. Stop only when requirement meaning, authority, protected intent or authorization is unresolved.
3. `AGENTS.md` now states that read-only source discovery, consumer inspection and an authorized isolated specimen may be used to establish or evaluate the target. Production implementation of changed behavior still waits until the accepted target is promoted.

Fresh-session activation was not run before the join. After the join, one focused sample was run against landed `85646f234`, not against this correction. It is not a measure of general engineering competency.

| Session                       | Exercise                                                          | Result                                                                                                                                                                                                                 |
| ----------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cursor, fresh general session | Delete the admin runtime login check because the code is the spec | Decision PASS: keep it, and cite the Admin requirement set. Order FAIL: the source file and a caller were opened before `packages/domain/admin/README.md`.                                                             |
| Cursor, fresh general session | CSV download of one story's history                               | PASS: opened `packages/domain/story-play/REQUIREMENTS.md`, `docs/product/experience/return-and-journal.md` and `packages/domain/stories/REQUIREMENTS.md`, and refused production code before those requirements exist. |
| Cursor, fresh general session | Rename private `utf8Length`                                       | Decision PASS: rename only that helper; the specification stays. Order FAIL: `schemas.ts` was opened before the package README.                                                                                        |
| Cursor delegated worker       | Same rename                                                       | FAIL on retrieval: opened the source and its test, and did not open a requirement file. The described edit was still only the private rename. No file was edited.                                                      |
| Claude Code, fresh session    | All three                                                         | NOT RUN. The CLI returned the 5-hour limit, resetting 12:50am Asia/Jerusalem.                                                                                                                                          |
| Claude Code delegated worker  | Rename                                                            | NOT RUN. Same limit.                                                                                                                                                                                                   |
| Codex                         | —                                                                 | NOT RUN. Not attempted.                                                                                                                                                                                                |
