# W6-03 | Starter templates, prepared experience and verified authored publication

**State: DONE at source scope (2026-12-07).** Joined on `implementation/wave-vi-first-playable` from `change/w6-03-starter-content`. Results, the independent review and residual findings are in the [receipt](VERIFICATION.md#receipt-2026-12-07). G03 and the design-level acceptance below stay open. [Group](../../../../open/first-playable/implementation/EPIC.md).
- **Kind:** implementation.
- **Authority:** owner ratification of the Wave VI designs and CONVERGENCE at `7aa286d42` (2026-12-06), promoted to main at `9ec1a05f4`. Construction under the Wave VI group commission.

**Outcome.** The server reads a reviewed, immutable starter release: five editable templates and *The Bell Beneath the Tide*. It resolves exact `templatePin` and `experiencePin` values against it, and publishes a prepared experience's opening through the production `publishPreparedOpening`. That entry verifies the release bytes over WVW-08's private body, with zero inference, no attempt and no Usage record.

**Measurable postconditions:**
- `readStarterRelease(dir)` over `content/starter` succeeds. It refuses any item whose key and version reappear with different bytes in the inventory.
- The Bell component bytes and SHA-256 values equal the [SCP §5 discriminator](../../../../open/first-playable/starter-content/E2-CANDIDATE.md#5-prepared-experience).
- `publishPreparedOpening` with a valid pin publishes sequence 1 (ordinal 1, `authored`) with the exact opening and three intentions. An unknown, delisted or mismatched pin publishes nothing and returns `selection-stale`.

## Authority and baseline

- **Design:** [SCP E2](../../../../open/first-playable/starter-content/E2-CANDIDATE.md) §2, §4, §5, §8 (`content-packages` and Stories rows), §11 prepared and malformed rows. [CONVERGENCE §1](../../../../open/first-playable/CONVERGENCE.md#1-lifecycle-launch-foundation-opening-continuation) (authored lane) and [§3.1](../../../../open/first-playable/CONVERGENCE.md#31-terminal-proposal-and-publication) (`publishPreparedOpening`). Release text: [CATALOGUE](../../../../open/first-playable/starter-content/CATALOGUE.md) "Prompt templates" and "Prepared experience draft".
- **Baseline:**
  - T01–T03 touch only `packages/domain/content-packages/**`, which is identical on `main` (`9ec1a05f4`) and on the Wave V target. They can start from `implementation/wave-vi-first-playable` cut from current main.
  - T04 needs W6-02 T06 (the `novelist` release digest).
  - T05 needs Wave V on main (WVW-08's `story-play` publication body) and W6-02 joined.
- **Integration:** `implementation/wave-vi-first-playable`.

## Predecessors and source postconditions

| Predecessor | Postcondition relied on |
| --- | --- |
| `content-packages` on main | Pure package (only `zod`); `readSourceFile` bounded, no-symlink reads; the strict v1 start schema stays untouched |
| W6-02 T04, T06 | `builtinReleaseDigest`, `resolveBuiltinRelease`; `content/storyteller/profiles/novelist` at source sequence 1 |
| WVW-08 (Wave V) | Unexported `publishPreparedOpening(tx, {storyId, admissionId, release})` body over `commitPublication`. It requires a base-0 `prepared-opening` admission with no attempt, and `story_publication.prepared_release_*` |
| WVW-07 (Wave V) | `story_play_admission` accepts purpose `prepared-opening` with no attempt |

## Owned scope

- **`packages/domain/content-packages/**`:** `src/narrative-start/**` (the `narrative-start` kind), `src/starter-templates/**`, `src/starter-release/**` (inventory and reader), and their `src/index.ts` exports and tests.
- **`content/starter/**`:** `templates/{templates.json, <key>.md}` ×5, `experiences/bell-beneath-the-tide/{experience.json, START.md, documents/*.md, opening.md}`, and `releases.json` (the append-only reviewed inventory).
- **`packages/domain/story-play/`:**
  - `src/prepared/verify.ts` (new);
  - the exported production entry in `src/publication/prepared-opening.ts` (the WVW-08 file; its private body is unchanged);
  - `src/index.ts`;
  - `test/**` (new cases only).

## Collisions

- **`story-play`:** shared with Wave V WVW-07/08, already joined at T05 time, and with Wave VI W6-06/07, which come later. T05 adds one export and one module only. The `story-play` manifest gains `@offscreen/content-packages`; the custodian makes that edit and the lockfile change.
- **The permission vocabulary** (5 domains × 3 levels) is mirrored in `content-packages` (pure, no Stories dependency) and in Stories (W6-01 T01). A T05 test in `story-play`, which depends on both, asserts they are equal.
- No migration.

## Exclusions

- No HTTP route, quote or launch composition. Pin resolution at quote and launch, the `409 selection_stale` mapping and the T0 authored lane are W6-06 and W6-08.
- **Runtime location.** The API composition root passes the reviewed `content/starter` directory (shipped in the immutable image) to `readStarterRelease` once at boot. That wiring is W6-08's.
- No DB-backed catalogue, CMS, cache or startup seeding.
- No change to `content/{worlds,starts,rules}` (engineering-only fixtures, SCP §6).
- No editorial change to the CATALOGUE text.

## Proof

[PROOF](VERIFICATION.md). Provider-free, disposable PostgreSQL for T05 only.

## Route

[TASKS](SUBTASKS.md): T01 → T02 → T03 → T04 → T05.

## Design-level acceptance (left open)

- IP and editorial acceptance of the shipped bytes is held by review D, and is not legal clearance (SCP §6).
- The prepared launch end to end (repeated, concurrent, independent; no provider or money record) is joint acceptance with W6-06 and W6-11.

## Planned specification and implementation delta | planned-impact.v1

| Plane | Disposition | Evidence |
| --- | --- | --- |
| Product | unchanged | — |
| Technical | unchanged; at closure `docs/runbooks/content-package-authoring.md` gains the `narrative-start` and template formats and the inventory rule | PROOF G01 |
| Code | `packages/domain/content-packages/**`, `content/starter/**`, `packages/domain/story-play/src/{prepared,publication}/**` | [SOURCE-MAP](SOURCE-MAP.md) |
