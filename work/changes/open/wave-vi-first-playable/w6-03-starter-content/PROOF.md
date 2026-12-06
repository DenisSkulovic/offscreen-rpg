# W6-03 | Proof

All NOT RUN at planning. G02 runs on a disposable PostgreSQL 18.7 behind `DB_TEST_ADMIN_URL`, serially; without it, NOT RUN. No provider and no paid call. No shared or production database.

| Gate | Before | Content |
| --- | --- | --- |
| G01 source | Join | `@offscreen/content-packages` build and tests (T01–T04); `@offscreen/story-play` build, typecheck and unit tests (T05); module graph (`content-packages` stays dependency-free apart from `zod`); lint |
| G02 native (worker, T05) | Join | The cases below |
| G03 prepared launch (acceptance lead, with W6-06 and W6-11) | Group acceptance | SCP §11 "Prepared launch repeated, concurrent or independent" and "Malformed artifact, retired source, incompatible settings" through the real launch route |

## G02 cases

Fixture: a story created through `createStoryInTransaction` with a prepared origin, and a base-0 `prepared-opening` admission written through WVW-07's admission body. `content/starter` is read with `readStarterRelease`.

- **Publication.** `publishPreparedOpening` gives one `story_publication` row: sequence 1, `passage_ordinal` 1, `kind = passage`, `provenance = authored`, `attempt_id` NULL, and the `prepared_release_*` trio equal to the pin. The passage text equals `opening.md` byte for byte, and `offered_intentions` holds the three CATALOGUE pairs. The three documents and the opening are in the managed edition. No `story_play_attempt`, Usage operation or reservation row exists.
- **Replay.** A second call for the same admission returns the same publication. Two concurrent calls give one publication (the second waits at the story root, then replays).
- **Independence.** Two stories from two launches have disjoint publications, editions and documents. An edit in one changes nothing in the other.
- **Refusals.** In every case nothing is written (row counts unchanged):
  - a pin with a wrong digest or an older version is `selection-stale`;
  - an admission with an attempt;
  - an admission at base 1;
  - a generated (non-`prepared-opening`) admission.
- **Integrity.** A `StarterRelease` value built directly by the test, whose opening bytes do not match its digest, throws on recompute, and nothing is published.
