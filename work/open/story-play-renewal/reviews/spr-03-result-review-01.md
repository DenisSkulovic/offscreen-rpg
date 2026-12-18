# SPR-03 | built-result review 01

**Reviewer:** independent read-only agent, 2026-12-18, at `84512849c` on `change/spr-03-story-play-core`. Static reading; nothing run. **Verdict:** do not join yet.

| ID     | Severity | Finding                                                                                                            | Disposition                                              |
| ------ | -------- | ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| H1     | High     | acceptance and closure records, the SPR-04 case list and the README source map missing                             | records written; T06 adds the map and list               |
| H2     | High     | `readLibrary` returns Document Collections' cursor, which can be a withheld document's path (SP-96)                | SPR-06 T04 (listing exclusion) and T08                   |
| M1     | Medium   | a fenced attempt shows an invented reason and a retry that `retry` refuses                                         | T06: fencing is a cancellation                           |
| M2     | Medium   | a notice arriving during a recheck is dropped (SP-180)                                                             | T06                                                      |
| M3     | Medium   | no notice when publication fences                                                                                  | T06                                                      |
| M4     | Medium   | story list: `opening_failed` without retry, mode hard-coded, prepared story recognised by accident (SP-97)         | T06                                                      |
| M5     | Medium   | a passage given as a workspace file skips SP-194's length check                                                    | T06                                                      |
| L1     | Low      | dead authored-profile lookup; an unparsable capture falls back silently                                            | T06                                                      |
| L2     | Low      | the prepared start leaks raw database errors                                                                       | T06                                                      |
| L3     | Low      | new tables import the old `columns.ts`                                                                             | SPR-05 (recorded)                                        |
| L4     | Low      | `game_runtime` may UPDATE every column of `story_step` and `story_attempt`; no `story_step` to `story_passage` key | T06                                                      |
| L5     | Low      | the operation deadline can expire under a late-starting attempt                                                    | SPR-04                                                   |
| L6     | Low      | write order differs from the stated lock order                                                                     | T06 (statement follows the code)                         |
| L7, L8 | Low      | story view on a dependency error; per-document version query; malformed `before`                                   | SPR-06 T08 with the Library reads, and T06 where trivial |

Also: SP-160 says spoiler class per version while SP-63 and the data model classify per document; SP-160 is aligned in T06.
