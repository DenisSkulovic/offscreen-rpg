# STO-META-01 | Presentation authoring bound and final package necessity assessment

**State:** Accepted ([review 01](review-pass-01.md), ACCEPT of `99abe1966`); joined to `main` at `171584111`. Closes the initial Storyteller renewal.
**Landed SHA:** `1715841118fa93e89767b6eacbce2e42b0a00678` (squash join on `main`)
**Kind:** implementation, compact direct route. The final planned Storyteller renewal pass.
**Approval and owner:** ChatGPT direction of 2026-12-09 ("Close STO-PUB-01 and finish the package renewal", parts B and C), with the owner-selected presentation policy.
**Integration:** `main`, standalone squash, from `9746cfb4b`. Branch `change/sto-meta-01-presentation-bound`, worktree `../offscreen-rpg-sto-meta-01`.

## Outcome

| Concern               | Before                                                   | After                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Presentation metadata | An open string map of well-formed strings, no size bound | `profileContentSchema` also requires at most 1,024 UTF-8 bytes as JSON (`PROFILE_LIMITS.presentationBytes`), empty by default. It applies to create, save and built-in publication. Copy and restore append a retained revision's content without re-parsing, so historical revisions are neither rewritten nor revalidated. Stored representation, digests, revision identity and consumer interfaces are unchanged; no migration |
| Package status        | "Known gaps" list                                        | [Package README](../../../../../packages/domain/storyteller/README.md#status-and-remaining-obligations) "Status and remaining obligations": connected to production code; built but not connected; not built; deferred obligations; proof gaps; structural debt and cross-package reads                                                                                                                                            |

**Review corrections:** the README says "connected to production code", not "used in production", and records that an exact retry of a pre-bound oversized create or save is refused by current validation before the receipt lookup.

**Removed:** `BUILTIN_MANIFEST_SCHEMA_ID` (no manifest field or reader used it; its only test asserted its own value); main-entrypoint exports of `builtinRootId`, `PostgresBlobStore` and `canonicalCreativeDefaults` (internal, or offered by `@offscreen/storyteller/schemas`; no production or neighbouring-test consumer); the vacuous `publishSkill still prepares then persists` unit test; the "Presentation is unbounded" gap.
**Kept after checking:** `publishSkill` and `PublishResult` (Stories and Story Play integration tests seed skills with them); `writerFacingSettingsSchema` and `WriterFacingSettingsV1` on the main entrypoint (Stories uses them there); the custom lifecycle operations and reads (intended, not yet connected); result types of exported operations.

Footprint: `packages/domain/storyteller/src` 3,524 → 3,522; tests 3,430 → 3,494.

## Proof (candidate-bound)

| Check                                                                                                                                            | Result                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build and typecheck: `@offscreen/storyteller`, `@offscreen/storyteller-publish`, `@offscreen/api`, `@offscreen/story-play`, `@offscreen/stories` | PASS                                                                                                                                                                                     |
| Storyteller unit                                                                                                                                 | PASS 34/34. New: presentation empty by default, exactly 1,024 bytes accepted and 1,025 refused, multibyte counted in bytes, JSON escaping counted, many small entries bounded as a whole |
| Storyteller native integration, disposable PostgreSQL 18                                                                                         | PASS 46/46. New: an oversized save is refused with no revision; a pre-bound oversized revision (an administrator write) is restored and copied unchanged                                 |
| Publisher tool tests                                                                                                                             | PASS 23/23                                                                                                                                                                               |
| ESLint, `@offscreen/storyteller` and `@offscreen/storyteller-publish`                                                                            | PASS                                                                                                                                                                                     |
| `pnpm check:structure`                                                                                                                           | PASS; unused-export leads are the intended lifecycle operations, their result types and `publishSkill`                                                                                   |

## Remaining

See the package README status section: management API and UI, portrait (not built); verified membership, exceptional data lifecycle, durable operator audit (deferred); HTTP catalogue-response witness, live publication, commit-boundary limit (proof gaps); `prepareSkill` debt and the `skills/publish.ts` name.
