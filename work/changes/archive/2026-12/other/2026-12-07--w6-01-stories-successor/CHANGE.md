# W6-01 | Stories successor: creative settings, provenance and intent v2

**State: DONE at source scope (2026-12-07).** Joined on `implementation/wave-vi-first-playable` from `change/w6-01-stories-successor`. G01 and G02 results, the independent review and residual findings are in the [receipt](PROOF.md#receipt-2026-12-07). Migration `0010_fearless_scarlet_spider` is joined. G03 and the design-level acceptance below stay open. [Group](../../../../open/wave-vi-first-playable/README.md).
- **Kind:** implementation.
- **Authority:** owner ratification of the Wave VI designs and CONVERGENCE at `7aa286d42` (2026-12-06), promoted to main at `9ec1a05f4`; construction under the Wave VI group commission.

**Outcome.** Every Stories configuration revision carries validated creative settings. Its first revision also records the template or prepared-release origin. Story Play's launch transaction (T0) can create a story from a custom premise, a template or a prepared experience through the existing `createStoryInTransaction`, then capture the effective settings at admission.

**Measurable postconditions:**
- `story_configuration.creative_settings` is `NOT NULL` on every row, including rows that existed before the migration.
- A create with a template or prepared origin stores exactly one all-or-none provenance trio, on revision 1 only.
- `readCaptureForAdmission` returns the stored settings, the profile's `creativeDefaults` and the resolved effective writer-facing settings.
- A create-story intent from before this Change never replays as equal to a new one (the intent label is `v: 2`).

## Authority and baseline

- **Design:** [CONVERGENCE §5](../../../../../designs/committee/first-playable/CONVERGENCE.md#5-creative-settings) (settings, precedence, rules), [§2.1–2.2](../../../../../designs/committee/first-playable/CONVERGENCE.md#21-command-receipts) (T0 calls `createStoryInTransaction`; Stories keeps its own receipt), [§7](../../../../../designs/committee/first-playable/CONVERGENCE.md#7-wave-v-provider-free-construction-boundary) (no WVW-04 amendment; a Stories successor). [SCP E2](../../../../../designs/open/starter-content/E2-CANDIDATE.md) §4 "Provenance columns", §5 "Settings mapping", §8 Stories row (counterpart conditions). Product canon: [profiles and settings](../../../../../../docs/product/storyteller/profiles-and-settings.md) "World maxima" and presets.
- **Baseline:** `main` after `implementation/domain-wave-v` is integrated, then W6-02 T01 joined on `implementation/wave-vi-first-playable`. Anchors in [SOURCE-MAP](SOURCE-MAP.md) were verified at `26a3e2d2f`. Recheck them at dispatch.
- **Integration:** `implementation/wave-vi-first-playable`.

## Predecessors and source postconditions

| Predecessor | Postcondition relied on |
| --- | --- |
| WVW-04 (joined) | `createStoryInTransaction` (savepoint, replay-before-write, `StoryCreationRefused`), `saveConfiguration` CAS, `readCaptureForAdmission`, `story_receipt` exact-intent replay |
| W6-02 T01 | `writerFacingSettingsSchema` and `WriterFacingSettingsV1` exported by `@offscreen/storyteller`; `ProfileRevisionCapture.creativeDefaults` |
| Wave V on main, then W6-02 T07 | Wave V migrations and W6-02's migration are on the stream before this Change generates its migration |

## Owned scope

- **`packages/domain/stories/**`:**
  - `src/configuration/creative-settings.ts` (new): the campaign permissions schema, the preset table, settings validation, and the pure `resolveEffectiveSettings`;
  - `story_configuration` columns: `creative_settings`, `settings_schema_version`, and the `template_{key,version,digest}` and `prepared_{key,version,digest}` trios, with their CHECKs;
  - `createStoryInTransaction`, `saveConfiguration`, `writeConfiguration` and `readCaptureForAdmission`, plus the intent label `v: 2`;
  - a new result kind `invalid-settings`.
- **Migration stream:** one generated migration, with a defaulted backfill.

## Interface selected by the planner (within the design)

- **Trusted origin.** Provenance and a prepared release's `inventionCeiling` and `locks` come from the server, never from a client body (SCP §4: "never client-granted authority"). They are therefore a separate typed argument:

  ```ts
  createStoryInTransaction(tx, actor, input, origin?)
  ```

  Here `origin` is `{kind: 'template', pin}` or `{kind: 'prepared', pin, inventionCeiling, releaseInvention, locks}`, supplied after release verification by Story Play (W6-06). `origin` takes part in the canonical intent. The zod-parsed `input` never contains it.
- **Revision 1 only.** The provenance trios are written on revision 1 and are NULL on later revisions, enforced by a CHECK. They are origin, never reapplied on save.
- **Lock vocabulary.** The lock strings accepted are `invention.<domain>` for the five domains. Any other lock is an unsupported lock, refused before admission (SCP §5).
- **Backfill value.** Existing rows are backfilled with the custom-world default (OD-W6-8a): `open-world` preset, ceiling and invention `broad` in every domain, no overrides, no locks. Preproduction rows only.

## Collisions

- **Migration stream:** serialized after Wave V and W6-02.
- **Stories exports:** the `createStoryInTransaction` signature and `ConfigurationCapture` change. Their only consumers are Wave V WVW-07 (`createStoryInTransaction`, `readCaptureForAdmission`) and W6-06. The `origin` argument is optional and the capture only gains fields, but `createStorySchema` gains the required `creativeSettings`, so WVW-07's launch call and the story-play and WVW-09 fixtures that create stories must pass explicit settings. T05 updates those call sites to the OD-W6-8a custom-world default (`open-world` with an explicit ceiling) so the integration target keeps building; W6-06 later replaces the launch call with its own composer.
- **`docs/product/storyteller/profiles-and-settings.md`:** read only.
- No other Change writes `packages/domain/stories/**` in Wave VI.

## Exclusions

- No HTTP route (`GET /creative-settings/options` and Customize belong to W6-08 and W6-09). Stories exports only the preset table and the limits that route serves.
- No quote, launch receipt or Usage step (Story Play, W6-06).
- No `story_publication` change (WVW-08 owns `prepared_release_*`).
- Mechanics-dependent controls stay reserved (OD-W6-8b).
- No WVW-04 amendment and no edit of migrations 0000–0004.

## Proof

[PROOF](PROOF.md). Provider-free, disposable PostgreSQL only.

## Route

[TASKS](TASKS.md): T01 → T02 → T03 → T04 → T05, serial. Every task shares the Stories `dist/`, and T03 consumes T01–T02.

## Design-level acceptance (left open)

- CAM/Stories native acceptance of the settings and provenance rules (SCP §11 "Edited, stale or cleared template", "Malformed artifact, retired source, incompatible settings") is owned by the acceptance lead, jointly with W6-06.
- Product acceptance of Customize is FSX's (W6-09).

## Planned specification and implementation delta | planned-impact.v1

| Plane | Disposition | Evidence |
| --- | --- | --- |
| Product | unchanged | — |
| Technical | unchanged (no technical owner of Stories relations); at closure CONVERGENCE §9 records the Stories amendment as implemented at source scope | PROOF G01–G02 |
| Code | `packages/domain/stories/**`, one migration | [SOURCE-MAP](SOURCE-MAP.md) |
