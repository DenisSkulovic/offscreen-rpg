# W6-02 | Storyteller built-in profiles, skills and creative defaults

**State: DONE at source scope (2026-12-07).** Joined on `implementation/wave-vi-first-playable` from `change/w6-02-storyteller-builtins`. G01 and G02 passed; the independent review returned ACCEPT; residual findings are in the [receipt](VERIFICATION.md#receipt-2026-12-07). Migration `0009_serious_thunderbolt` is joined. G03 and the design-level acceptance below stay open. [Group](../../../../open/first-playable/implementation/EPIC.md).
- **Kind:** implementation.
- **Authority:** owner ratification of the Wave VI designs and CONVERGENCE at `7aa286d42` (2026-12-06), promoted to main at `9ec1a05f4`; construction under the Wave VI group commission.

**Outcome.** An operator can publish the four reviewed built-in Storyteller profiles and their five craft skills from Git into the database, as immutable releases, with typed creative defaults. The server can then resolve the default profile (`novelist`), list exactly the profiles a player may select, and resolve an exact built-in release for a prepared experience.

**Measurable postconditions:**
- `tools/storyteller-publish` publishes `content/storyteller/**` into an empty database. A second run with the same manifests reports `replayed` for every profile and writes nothing.
- A profile revision carries `creativeDefaults`. Every place the body takes part in identity (digest, revision equality, copy, restore, custom save) also covers the defaults.
- `defaultProfile` returns the active `novelist` head, or `unavailable`, never another profile. `resolveBuiltinRelease(key, sourceSequence, digest)` returns the exact revision or nothing.

## Authority and baseline

- **Design:** [SCP E2](../../../../open/first-playable/starter-content/E2-CANDIDATE.md) §2, §3 (all subsections), §8 Storyteller row (counterpart conditions), §11 Storyteller rows. [CONVERGENCE §5](../../../../open/first-playable/CONVERGENCE.md#5-creative-settings) (`WriterFacingSettingsV1`). Release text: [CATALOGUE](../../../../open/first-playable/starter-content/CATALOGUE.md) (profiles, typed creative defaults, craft skills).
- **Baseline:** `main` after `implementation/domain-wave-v` (WVW-01..10) is integrated. Source anchors in [SOURCE-MAP](SOURCE-MAP.md) were verified on `implementation/domain-wave-v` at `26a3e2d2f`. Recheck them at dispatch.
- **Integration:** `implementation/wave-vi-first-playable`, never main directly.

## Predecessors and source postconditions

| Predecessor | Postcondition relied on |
| --- | --- |
| WVW-03 (joined) | `storyteller_profile_builtin_key_key` unique and the built-in CHECK; `insertRevision`, `lockRoot`, `headRevision`, `exactRevision`; `prepareSkill` and `publishSkill`; `requireSelectableProfileInTransaction` |
| WVW-04 (joined) | `storyteller_profile_revision_profile_id_id_key` unique `(profile_id, id)` (the target of the release composite FK) |
| Wave V on main | Wave V migrations 0005 onward are on the stream before this Change generates its migration |

## Owned scope

- **Storyteller** (`packages/domain/storyteller/**`):
  - `src/settings/writer-facing.ts` (new): the shared `writerFacingSettingsSchema` (`WriterFacingSettingsV1`), exported for Stories;
  - `creative_defaults jsonb NULL` on `storyteller_profile_revision`, carried by `profileContentSchema`, `normalizeContent`, `contentOf`, `insertRevision`, `readProfileRevision` and the revision view;
  - the `storyteller_builtin_release` relation;
  - skill persistence factored out of `publishSkill`, with integrity verification of a reused version;
  - `src/builtins/**` (new): manifest schema, release digest, built-in root id, publication, availability, `resolveBuiltinRelease`;
  - reads: `listSelectableProfiles` and `defaultProfile`.
- **Operator command:** `tools/storyteller-publish/**` (new workspace package).
- **Release data:** `content/storyteller/**` (new): 4 profiles and 5 skills, byte-exact from the CATALOGUE.
- **Migration stream:** one generated migration (the next free number at generation), plus the registry and identity list.

## Collisions

- **Migration stream** (the shared exclusive writer set in the [Wave V group README](../../../../open/domain-capabilities/implementation/EPIC.md), "Shared exclusive writers"): serialized with W6-01 and every Wave V migration. W6-02 generates before W6-01, because W6-01 imports this Change's settings schema.
- **Storyteller exports:** W6-01 consumes `writerFacingSettingsSchema` and `ProfileRevisionCapture.creativeDefaults` (T01). W6-03 consumes `resolveBuiltinRelease` and the release digest (T04, T06). W6-06 consumes `defaultProfile` and `listSelectableProfiles`.
- **Lockfile and manifests:** the new `tools/storyteller-publish/package.json` and its lockfile entry belong to the custodian, on the Change branch, before T06.
- No other Wave VI Change writes `packages/domain/storyteller/**`.

## Exclusions

- No remote operator endpoint, startup or migration seeding, or API change. The HTTP profile routes are W6-08.
- No portrait or media path (the presentation map stays empty).
- No change to `listProfiles`, custom create/save/archive semantics, or skill numbering.
- **Duplicate-mount seam (SCP §3.3):** already closed at source. `skillSetRefusal` (`src/profiles/operations.ts:349–363`) refuses `ambiguous-skill` on create, save and restore. No task.
- No publication to any shared or production database, and no paid call.

## Proof

[PROOF](VERIFICATION.md). Provider-free; native gates run only on a disposable PostgreSQL. The operator's production publication is a separate operational Task after acceptance.

## Route

[TASKS](SUBTASKS.md): T01–T07. T01 → T02 → T03 → T04 → T05; T06 can run beside T01–T05 after T01; T07 last.

**Size.** Seven tasks, well above the 5–10 minute band. The alternative split is "settings and release relation" against "publisher, content and command". It would leave a release relation with no writer, and the content's acceptance (byte-exact digests) needs the publisher's check mode. So it is kept as one Change.

## Design-level acceptance (left open)

- Editorial acceptance of the release bytes is held by review D. Publication to a real environment, and creative quality, need separate authorization.
- STO native acceptance (SCP §11 Storyteller rows) by the acceptance lead.

## Planned specification and implementation delta | planned-impact.v1

| Plane | Disposition | Evidence |
| --- | --- | --- |
| Product | unchanged (SCP ratified) | — |
| Technical | unchanged: no `docs/technical` owner describes Storyteller relations today. At closure the SCP E2 standing line records `implemented at source scope` | PROOF G01–G03 |
| Code | `packages/domain/storyteller/**`, `tools/storyteller-publish/**`, `content/storyteller/**`, one migration | [SOURCE-MAP](SOURCE-MAP.md) |
