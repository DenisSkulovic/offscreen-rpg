# W6-01 | Source map

Verified on `implementation/domain-wave-v` at `26a3e2d2f` (2026-12-06). Paths are relative to `packages/domain/stories/`. Stories is not on main at `9ec1a05f4` (WVW-04 is a Wave V Change), so this Change waits for Wave V integration.

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `src/db/tables.ts:113–155` `storyConfiguration` | PK `(story_id, revision)`; composite FK `(profile_id, profile_revision_id)` → Storyteller; `direction` stored as a JSON string literal (NUL-safe) | Settings and provenance columns, and CHECKs (T02) |
| `src/db/tables.ts:36–40` | `hex64`, `inList` helpers | Reused (T02) |
| `src/stories/identity.ts:48–55` `requestIntent` | `canonicalJson({v: 1, action, actor, input})`; exact-intent replay in `story_receipt` | `v: 2` (T03) |
| `src/stories/schemas.ts:4–16, 60–75` | `STORY_LIMITS`; `wellFormed` rejects lone surrogates and NUL; `createStorySchema` and `saveConfigurationSchema` are strict | `creativeSettings` added (T03) |
| `src/stories/create-story.ts:71–180` | Parse, then replay, then a savepoint with collection, story, member, profile selection, references, configuration and receipt. Refusals after a write throw `StoryCreationRefused` | Settings validation before replay; `origin` argument; settings and trio written (T03) |
| `src/configuration/save-configuration.ts:36–159` | Root `FOR UPDATE`, admin check, receipt, CAS, pin, references, revision N+1 | Settings carried and validated (T03) |
| `src/configuration/write-configuration.ts:20–48` | Inserts one configuration revision and its references | Writes settings and trio (T03) |
| `src/configuration/capture.ts:11–93` | `readCaptureForAdmission` takes no lock; reads the current revision, `readProfileRevision` and references | Settings, defaults, effective settings and origin (T04) |
| `src/stories/results.ts:1–52` | `not-available`, `copy-first`, `operation-conflict`, `invalid-input`, `stale-revision` | `invalid-settings` (T03) |
| `src/index.ts:1–18` | Exports `createStoryInTransaction`, `readCaptureForAdmission`, `STORY_LIMITS` | Settings exports (T01, T03) |
| `test/integration/stories.integration.ts:154–713` | Atomicity, concurrency, replay, CAS, composition and premise round-trip suites | Ported to pass `creativeSettings`; new cases (T05) |
| `packages/foundation/db/migrations/0004_stories.sql:85–86` | `REVOKE UPDATE, DELETE` on configuration, reference and receipt | New columns inherit; no new grant (T05) |
| `@offscreen/storyteller` (after W6-02 T01) | `writerFacingSettingsSchema`, `ProfileRevisionCapture.creativeDefaults` | Imported (T01, T04) |
| WVW-07 [SOURCE-MAP](../../../archive/2026-12/other/2026-12-06--wvw-07-story-play-working/SOURCE-MAP.md) row 1 | WVW-07 consumes `createStoryInTransaction` and `readCaptureForAdmission` | Source-compatible: optional argument, additive capture |

**Gaps.** No source gap. The prepared lock vocabulary is not defined by the design beyond "≤16, ≤64 ASCII". This Change accepts only `invention.<domain>` and refuses anything else as an unsupported lock, which is the design's fail-closed rule. The Bell experience declares no locks.
