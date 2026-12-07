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

## Construction receipt, T01–T03 (2026-12-06; Change open for T04–T05)

Source: `change/w6-03-starter-content` (base `implementation/wave-vi-first-playable` `0ab0ed888`). Not joined: T04 needs W6-02 T06, and T05 needs WVW-07/08 and W6-02.
- **Tests:** `@offscreen/content-packages` 21/22. All new tests pass: narrative-start 3/3, starter-templates 2/2, starter-release 7/7. The one failure (`source-files.test.mjs` "rule and start directory imports reject aggregate…") fails identically on the base `0ab0ed888`, as checked by the coordinator; it is baseline noise. The 8 existing lint errors in that test file are also baseline.
- **Typecheck:** clean.
- **Independent diff review:** ACCEPT WITH DEFERRED, with no Critical or High findings. Deferred, for the owner of T04:
  - M1: the inventory check is one-directional; a listed release missing on disk should raise `release-missing`.
  - L2: the lone-surrogate regex is defensive only.
  - L3: reject duplicate locks; consider a preset enum.
  - L4: return frozen arrays or copies.
  - L5: a missing `experiences/` directory gives a raw ENOENT.
  - Contract note: `recommendedProfile {key, sourceSequence, digest}` is richer than the SCP §5 `recommendedProfileKey` and matches its "exact, never latest" intent.
  - L1 (index formatting) is fixed.

