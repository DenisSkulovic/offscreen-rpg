# MEX-02 built-result review 01

**Reviewed:** `4f0add3b0`. **Reviewer:** independent agent (Claude), read-only. **Verdict:** APPROVED WITH CONDITIONS. No Critical or High findings.

The reviewer confirmed the following:

- the lock order: finance, then scope, then admit, in dispatch and in settlement;
- no transaction is open across the send;
- replay and recovery never resend or charge again;
- the early effect id is awaited before settlement and makes a `notSent` release refuse;
- the scope binding, including the advisory lock;
- erasure, and `admit` turning false at settlement, both settle the call and never accept a result;
- the lint-control edits match the design.

| #          | Severity | Finding                                                                         | Disposition                                                           |
| ---------- | -------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| M1         | Medium   | MEX-16 token counts and the not-clear case were untested                        | Fixed: two spec tests added (`ba3622c76`).                            |
| M2         | Medium   | MEX-23 was proven against hand-written DDL, not the schema                      | Carried to MEX-03: the real migration replaces the fixture.           |
| M3         | Medium   | An unacknowledged release returned a clean failure                              | Fixed: the call returns `held`, with a spec test that failed first.   |
| M4         | Medium   | Ordinals collide across turns under one operation                               | MEX-21 states one turn per operation; running it again is its replay. |
| MEX-14     | Low      | "Never clears the conflict" was untested                                        | Fixed: spec test added.                                               |
| L1–L3      | Low      | MEX-10, MEX-11 and MEX-17 wording                                               | Fixed in REQUIREMENTS.md.                                             |
| L4         | Low      | A crash between settlement and `onResult` loses the unused proposals; inherited | Documented in the README's known gaps.                                |
| L5         | Low      | Denials mapped to `deadline`; inherited                                         | Kept: the consumer's reasons are a closed set.                        |
| L6, L7, L9 | Low      | Unreachable branch, naming, empty test glob                                     | Fixed.                                                                |
| L8         | Low      | `console.error`                                                                 | Kept: it matches Story Play's call-path logging.                      |
| L10        | Low      | Orphan texts after a lost race; inherited and harmless                          | Kept.                                                                 |

The developer also found and fixed one more race: `rowToRun` could adopt another scope's committed row. It now throws `ScopeMismatch`.

Result at `ba3622c76`: build, typecheck and lint PASS; integration 36/36 PASS, run twice. `check:structure` refuses the two design-approved control edits until they are declared at the join.
