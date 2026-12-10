# WEB-SESSION-01 | Session fence, native read ordering and bounded command recovery

**Closed 2026-12-10** in the work cleanup: no longer current work. The reason and what never passed are in the [archive index](../../README.md). The text below is the record as it stood at closure.

**State: SOURCE JOINED — ACCEPTANCE PENDING.** Compact direct Change. The owner directed the `main` join on 2026-12-07 after review. Not qualified or architecturally accepted.

## Authority

Owner direction 2026-12-07: take over the remaining Cursor frontend work and complete the session-isolation correction with the decisions relayed from the owner's design review. Evidence: the investigation on `investigate/hor-session-isolation` (`0fed149c0`). Base: `main` `64049eaeb` (WEB-HTTP-01), updated to `0a50790a5`. Branch `change/web-session-01`, worktree `/home/dskul/projects/offscreen-rpg-web-session-01`.

## Outcome

The current behavior is stated in [First Story Experience §5.1, §5.2 and §6](../2026-12-10--first-playable/first-story-experience/E2-CANDIDATE.md#6-session-incarnation-h3-g06-cf-8).

- One persistent `OwnerScope`; every authenticated page confirms its identity with `PageIdentity`. A changed session reloads itself; a server refusal shows a Reload button.
- Private ordering counters are removed in favour of Query cancellation. Only a bare refusal marker outlives the normal cache lifetime.
- Stored pointers are parsed with Zod. Unreadable records disable paid controls and are never overwritten.
- `GET /stories/:storyId/operations/:operationId` accepts the command's quote and can answer `command_not_admitted`, reusing the launch absence proof.
- Carries [WEB-CRAFT-02](../2026-12-10--web-craft-02/ISSUE.md).

No migration, no new table, no new dependency beyond declaring the already used `zod` 4.6.7 in two web packages.

## Proof

| Check                                                                                           | Result                                                                                                                                                                                                          |
| ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web package, web host, API and Story Play typecheck, unit tests and build                       | PASS                                                                                                                                                                                                            |
| Story Play `command-admission` and `launch-admission` integration on disposable PostgreSQL 18.7 | PASS, 45/45                                                                                                                                                                                                     |
| Playwright suite on disposable PostgreSQL, Redis, SeaweedFS and local Temporal                  | `--workers=1`: 40 passed, 35 skipped. With 4 workers `live/stream.spec.ts` "viewing a settled story makes no model call" failed (it passes alone); it counts a model log shared by all workers (inferred cause) |
| ESLint and Prettier on changed files, `lint:deps`, `lint:web:negatives`                         | PASS                                                                                                                                                                                                            |
| `repo:docs-health`                                                                              | FAIL, 12 violations, the same count as the base                                                                                                                                                                 |

After merging `main` `0a50790a5` (API-CRAFT-01) as `43e55ed16`: affected build, typecheck, tests and `lint:deps` PASS; Playwright `--workers=1` 40 passed, 35 skipped.

NOT RUN: paid or live provider, deployment, full-stack qualification, browser proof of a lost paid command (the funding seam is blocked), API `first-story-http` integration.

## Review

Independent diff review of `64049eaeb..6a994909c`, with a lighter pass over WEB-HTTP-01 `64049eaeb`, 2026-12-07: no Critical or High finding. Corrected afterwards: tests that did not prove the unreadable-record block (now fail without it), a notice that claimed the request was never received, and a `%2F` gap in the WEB-HTTP-01 `/api/` path guard. Web typecheck, tests and build PASS on the corrected source. The reviewer did not run PostgreSQL or browser suites.

## Remaining

- Final acceptance, including browser proof of a lost paid command once the funding seam exists.
- Session-incarnation headings in the technical docs still say "selected, not implemented".
