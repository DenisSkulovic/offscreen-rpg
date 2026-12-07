# W6-01 | Task queue

- **Base:** `implementation/wave-vi-first-playable` with Wave V on main and W6-02 T01 joined. Anchors verified at `26a3e2d2f`; recheck at dispatch.
- **State:** T01 done (`599d687836`) and held on the Change branch until the Change-level gate passes. **Selected task:** none.
- **Contract owners:** [CONVERGENCE §5.1](../../../../designs/committee/first-playable/CONVERGENCE.md#51-persisted-shape), [SCP §4](../../../../designs/open/starter-content/E2-CANDIDATE.md#4-templates-and-prepared-experiences-release-data) and [CHANGE](CHANGE.md) "Interface selected by the planner".
- **Shared locks:** the migration stream belongs to T05.
- **DAG:** T01 → T02 → T03 → T04 → T05, serial. All of them share the Stories `src/` and `dist/`.
- **Paths below** are relative to `packages/domain/stories/` unless they start with `tools/` or `packages/`.

## T01 | Settings schema, presets and resolution | DONE

- **Depth:** PATCH.
- **Requires:** W6-02 T01 joined.
- **May write:** `src/configuration/creative-settings.ts` (new), `src/index.ts`, `test/unit/creative-settings.test.ts` (new).
- **Read:** CONVERGENCE §5 (types, rules, precedence); product "profiles and settings" L66–80 (domains, permissions, the three presets); `src/stories/schemas.ts:12–16` (the `wellFormed` helpers).
- **Algorithm:**
  - **Vocabulary.**
    - `INVENTION_DOMAINS = ['characters','places','groups','worldElements','history']`;
    - `INVENTION_LEVELS = ['reference-only','compatible-additions','broad']`, ordered by index;
    - `INVENTION_PRESETS = ['canon-bound','grounded-expansion','open-world','custom']`.
  - **`expandPreset(preset, ceiling)`.**
    - `canon-bound`: every domain `reference-only`.
    - `grounded-expansion`: `min(compatible-additions, ceiling[d])` for characters, places and worldElements; `reference-only` for groups and history.
    - `open-world`: `ceiling[d]`.
    - `custom`: undefined.
  - **`creativeSettingsInputSchema`** (client, strict):

    ```text
    {overrides: writerFacingSettingsSchema, invention, inventionPreset, inventionCeiling?}
    ```

  - **`storedCreativeSettingsSchema`** (strict):

    ```text
    {overrides, invention, inventionPreset, inventionCeiling, locks}
    ```

    `locks` holds at most 16 unique strings matching `^invention\.(characters|places|groups|worldElements|history)$`. Stored JSON never carries a number.
  - **`validateSettings(next, ceiling, locks, lockedValues?)`** returns `ok` or `{kind: 'invalid-settings', issues}`. The rules:
    - `invention[d] ≤ ceiling[d]` for every domain;
    - a named preset must equal `expandPreset(preset, ceiling)` (a typed conflict otherwise);
    - every locked domain equals `lockedValues[d]`;
    - any lock outside the vocabulary is `unsupported-lock`.
  - **`resolveEffectiveSettings(profileDefaults | null, stored)`** returns `{writerFacing, permissions}`. `writerFacing` replaces each top-level field of the defaults by the override's field when present; nothing is merged inside a field. `permissions` = `{invention, inventionCeiling, inventionPreset, locks}`.
  - Export the vocabulary, `expandPreset`, the schemas, `resolveEffectiveSettings` and `CREATIVE_SETTINGS_LIMITS` (the bounds, for W6-08's options route).
- **Test:** `pnpm --filter @offscreen/stories test`:
  - the three preset expansions against the Bell ceiling from the CATALOGUE;
  - an override of `tone` keeps the profile's `dramaticRhythm`;
  - `null` defaults give the overrides alone.
- **Negative:** each refused:
  - `invention.characters = broad` over a `compatible-additions` ceiling;
  - `open-world` with values that do not equal the ceiling;
  - a lock `pace`;
  - a NUL in `overrides.tone.guidance` (refused by the Storyteller schema).
- **Stop:** a rule needs a value the design does not define.

## T02 | Relations | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** T01.
- **May write:** `src/db/tables.ts`, `test/unit/tables.test.ts`.
- **Read:** `src/db/tables.ts:113–155` (`storyConfiguration`), `:36–40` (`hex64`, `inList`); stack-data (B) CHECK conventions.
- **Algorithm:** `storyConfiguration` gains the following, with every constraint named `story_configuration_<…>_check`:
  - `creative_settings jsonb NOT NULL`, with CHECK `jsonb_typeof(creative_settings) = 'object'`.
  - `settings_schema_version smallint NOT NULL`, with CHECK `= 1`.
  - `template_key text`, `template_version integer`, `template_digest text`, and the same three for `prepared_`.
  - Per trio, an all-or-none CHECK: `(key is null) = (version is null) and (key is null) = (digest is null)`. Each trio also gets: key `^[a-z0-9-]{1,64}$`, `version >= 1`, digest hex64.
  - CHECK `template_key is null or prepared_key is null` (one origin).
  - CHECK `revision = 1 or (template_key is null and prepared_key is null)` (origin on revision 1 only).
- **Test:** the tables unit test asserts every new column and CHECK name.
- **Stop.**

## T03 | Create and save | PLANNER-READY

- **Depth:** high: replay identity and authority.
- **Requires:** T02.
- **May write:** `src/stories/{create-story,schemas,identity,results}.ts`, `src/configuration/{save-configuration,write-configuration}.ts`, `src/index.ts`, `test/unit/operations.test.ts`.
- **Read:** `src/stories/create-story.ts:71–180` (order, savepoint, refusal contract); `src/stories/identity.ts:48–55` (`requestIntent` `v: 1`); `src/stories/schemas.ts:60–75`; `src/configuration/save-configuration.ts:36–159`; `src/configuration/write-configuration.ts:20–48`; `src/stories/results.ts:1–52`; CHANGE "Interface selected by the planner".
- **Algorithm:**
  - **`requestIntent`** emits `v: 2`, for both actions.
  - **`createStorySchema`** gains `creativeSettings: creativeSettingsInputSchema`.
  - **`createStoryInTransaction(tx, actor, input, origin?)`:**
    - `origin` is validated by its own strict schema. An invalid origin is a thrown programming error, not a client refusal.
    - The intent input becomes `{title, profilePin, direction, references, creativeSettings, origin: origin ?? null}`.
    - **Settings validation is pure.** It runs right after parsing, before the replay lookup, and returns `invalid-settings` before any write. For the ceiling and locks:
      - prepared: the ceiling and locks are the origin's, and a client `inventionCeiling` is refused;
      - otherwise: the client `inventionCeiling` is required, and `locks = []`.
    - For a prepared origin, `lockedValues` is `origin.releaseInvention`, the release's own recommended values.
    - `writeConfiguration` writes the stored settings, `settings_schema_version = 1` and the trio from `origin`.
  - **`saveConfigurationSchema`** gains `creativeSettings: creativeSettingsInputSchema` without `inventionCeiling`. The save reads the current revision's stored ceiling and locks, and uses the current invention as `lockedValues`. A locked domain therefore keeps the release value by induction from revision 1. It validates, then writes revision N+1 with the carried ceiling and locks and NULL trios. `invalid-settings` returns before any write.
  - **`writeConfiguration`'s input** gains `creativeSettings` and `origin`.
- **Test:** unit tests:
  - the `v: 2` intent text;
  - a different `origin` gives a different intent;
  - schema refusals: a client ceiling with a prepared origin, and a missing ceiling with a custom create.
- **Negative:** a client body carrying `locks`, `origin` or `template_key` is refused by the strict schema.
- **Stop:** T0 (CONVERGENCE §2.2 step 5) cannot pass the origin without a Story Play type that does not exist yet. The origin type is declared here; W6-06 imports it.

## T04 | Capture for admission | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** T03.
- **May write:** `src/configuration/capture.ts`, `src/index.ts`, `test/unit/operations.test.ts`.
- **Read:** `src/configuration/capture.ts:11–93`; W6-02 `ProfileRevisionCapture.creativeDefaults`.
- **Algorithm:** `ConfigurationCapture` gains:
  - `creativeSettings` (stored, parsed with `storedCreativeSettingsSchema`; a parse failure throws as an integrity failure);
  - `profile.creativeDefaults`;
  - `effectiveSettings = resolveEffectiveSettings(…)`;
  - `origin` (the revision-1 trios, read from revision 1 of the story: `{template?, prepared?}`).

  No lock is added: the caller already holds the lock-order prefix.
- **Test:** unit tests of the mapping.
- **Stop.**

## T05 | Migration and native qualification | PLANNER-READY

- **Depth:** PATCH, then VERIFY.
- **Requires:** T04, W6-02 T07 joined, and a merge of the current integration head.
- **May write:**
  - `packages/foundation/db/migrations/**`;
  - `tools/db-migrations/test/fixtures/schema-baseline.json`;
  - `tools/db-migrations/scripts/rolling-guards.test.mjs`;
  - `packages/foundation/db/test/unit/migration-journal.test.ts`;
  - `test/integration/stories.integration.ts`;
  - the WVW-07 launch call of `createStoryInTransaction` in `packages/domain/story-play/src/admission/**` and the story-creating fixtures under `packages/domain/story-play/test/**` (the call sites only: pass explicit `creativeSettings`).
- **Read:** the WVW-10 T07 recipe; `0004_stories.sql:85–86` (REVOKE pattern; the new columns inherit the table grants); [PROOF](PROOF.md).
- **Algorithm:**
  1. Run `drizzle-kit generate`. Edit the generated SQL so that it:
     - adds `creative_settings` with `DEFAULT` set to the backfill value from CHANGE (canonical JSON) and `settings_schema_version` with `DEFAULT 1`;
     - then runs `ALTER COLUMN … DROP DEFAULT` on both, so every new write is explicit.

     The trios are nullable, with no backfill.
  2. Update the baseline, the journal test and the rolling guards.
  3. Port the existing integration suites, and the story-play call sites and fixtures above, to pass `creativeSettings` (`open-world`, explicit ceiling). Change nothing else in story-play.
  4. Add the PROOF G02 cases.
- **Test:** PROOF G01 and G02.
- **Stop:**
  - the rolling guard refuses `ADD COLUMN … NOT NULL DEFAULT`;
  - a pre-existing migration diff;
  - a G02 case fails.
