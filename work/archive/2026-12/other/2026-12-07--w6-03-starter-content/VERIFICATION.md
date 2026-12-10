# W6-03 | Proof

G01 and G02 results are in the [receipt](#receipt-2026-12-07); G03 is NOT RUN. G02 runs on a disposable PostgreSQL 18.7 behind `DB_TEST_ADMIN_URL`, serially; without it, NOT RUN. No provider and no paid call. No shared or production database.

| Gate | Before | Content |
| --- | --- | --- |
| G01 source | Join | `@offscreen/content-packages` build and tests (T01–T04); `@offscreen/story-play` build, typecheck and unit tests (T05); module graph (`content-packages` stays dependency-free apart from `zod`); lint |
| G02 native (worker, T05) | Join | The cases below |
| G03 prepared launch (acceptance lead, with W6-06 and W6-11) | Group acceptance | SCP §11 "Prepared launch repeated, concurrent or independent" and "Malformed artifact, retired source, incompatible settings" through the real launch route |

## G02 cases

Fixtures: base-0 `prepared-opening` admissions written through WVW-07's admission body, and one story created through `createStoryInTransaction` with a prepared origin whose admission row the test writes directly, because the admission body cannot take an origin. `content/starter` is read with `readStarterRelease`.

- **Publication.** `publishPreparedOpening` gives one `story_publication` row: sequence 1, `passage_ordinal` 1, `kind = passage`, `provenance = authored`, `attempt_id` NULL, and the `prepared_release_*` trio equal to the pin. The passage text equals `opening.md` byte for byte, and `offered_intentions` holds the three CATALOGUE pairs. The three documents and the opening are in the managed edition. No `story_play_attempt`, Usage operation or reservation row exists.
- **Replay.** A second call for the same admission returns the same publication. Two concurrent calls give one publication (the second waits at the story root, then replays).
- **Independence.** Two stories from two launches have disjoint publications, editions and documents. An edit in one changes nothing in the other.
- **Refusals.** In every case nothing is written (row counts unchanged):
  - a pin with a wrong digest or an older version is `selection-stale`;
  - an admission with an attempt;
  - an admission at base 1;
  - a generated (non-`prepared-opening`) admission.
- **Integrity.** A `StarterRelease` value built directly by the test, whose opening bytes do not match its digest, throws on recompute, and nothing is published.

## Construction receipt, T01–T03 (2026-12-06)

Source: `change/w6-03-starter-content` (base `implementation/wave-vi-first-playable` `0ab0ed888`). The test failure noted here is corrected (below).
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

## Receipt (2026-12-07)

Candidate `00bd6bff1`, containing target `fb25d854f`. Node 24.19.0.

| Gate | Result |
| --- | --- |
| G01, Change scope | PASS. Workspace build, typecheck and test 69/69 (forced); unit tests: `@offscreen/content-packages` 23/23, `@offscreen/story-play` 101/101; module-graph tests 39/39; `content-packages` depends only on `zod`; eslint adds no finding |
| Repository-wide lint and module-graph run | **FAIL at the target baseline, no candidate difference** (below). Joined on the same disposition as W6-01 and W6-02 |
| G02 | PASS. `@offscreen/story-play` `test:integration` 154/154, 0 skipped, serial, disposable PostgreSQL 18.7 (loopback, removed afterwards) |
| G03 | NOT RUN (acceptance lead, with W6-06 and W6-11) |

**Baseline comparison** (target `fb25d854f` against `e2438eabf`): the same eslint findings, the same `pnpm lint:deps` 1 error and 12 warnings, and the same module-graph findings plus the new `story-play` to `content-packages` edge. `source-files.test.mjs` keeps its 8 lint errors from the target.

**Integrity regression.** Changing only the opening passage, `START.md` or a supporting document, with the byte metadata and release digest unchanged, throws `corrupt` and publishes nothing (unit and native). So do rewritten metadata, a changed intention, title or digest.

**Pre-existing test.** The Rules aggregate fixture never listed `RULES.md` in its pages, so it did not cross the limit; both cases now require the bounded reader's refusal of the exact crossing file. Limits are unchanged.

**Dependency:** `@offscreen/story-play` gains `@offscreen/content-packages` (`workspace:*`); no other resolution changes.

**Independent review:** no Critical or High over `fb25d854f..25b8f5fde`. Its README, comment, runbook and literal-pin findings are fixed at `00bd6bff1`.

**Open before W6-06 dispatch (planner):** `admitInTransaction` creates the story itself and passes no origin, while W6-06 T04 plans `createStoryInTransaction` with a prepared origin followed by that body. Composed as written, the second creation has another intent under the same key; using only the body loses the origin, release ceiling and locks.

**For W6-06:** call `verifyPreparedRelease(release, pin)` first and map `selection-stale`; replay the command receipt before publishing, because the wrapper checks the pin before replay by admission; take ceiling, locks, preset, title and recommended profile from `resolveExperience`; pass the same pin to Stories and to publication.

**Open for the owner:** the Bell `summary` in `experience.json` is not CATALOGUE text (the catalogue gives none) and describes the composition rather than the story. It is player-facing and part of the version 1 digest.

**Residual, recorded:**
- Medium (content release owner): validation accepts an experience every launch would refuse (unknown or conflicting preset, duplicate locks, `START.md` over 24,000 units, NUL in intentions or titles). The current release is unaffected.
- Medium (content release owner): resolved releases are the held mutable objects.
- Medium (MONO): `turbo.json` test inputs omit `content/`, so a content-only edit can return a cached PASS.
- Medium (W6-08): `.dockerignore` excludes `content`, which the API must ship.
- Low (content release owner): a listed release missing on disk is not detected; a missing `experiences/` directory gives a raw error.

