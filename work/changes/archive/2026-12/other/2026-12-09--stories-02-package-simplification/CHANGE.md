# STORIES-02 | Stories package simplification

**State:** Done at source scope (2026-12-09). Candidate `9c5fe249c`; independent built-result review ACCEPT, no Critical or High, no corrective iteration ([review](REVIEW.md)); squash-joined to `main` at `81a134549` ([archive ledger](../../README.md)).
**Kind:** implementation (behavior-preserving simplification), compact direct route.
**Approval and owner:** ChatGPT planner direction of 2026-12-09 ("STORIES-02 — Stories package simplification", baseline `3a7b49f53`). Requirements: [Stories requirements](../../../../../../packages/domain/stories/REQUIREMENTS.md), unchanged.
**Integration:** `main`, standalone squash, from `c359f5b92`. Branch `change/stories-02-package-simplification`, worktree `../offscreen-rpg-stories-02`. The STORIES-01 worktree was retired first: it was clean and its landed tree matched `main`.

## Planned impact (planned-impact.v1)

| Row       | Disposition                                                                                                                                                                                                                                                              |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Product   | unchanged: no player-visible behavior changes.                                                                                                                                                                                                                           |
| Technical | unchanged: guarantees, schema, privileges, intents, identities, locks and transactions are as before.                                                                                                                                                                    |
| Code      | changed (Stories owner): root entry point narrowed; internal re-export chains removed; stored settings schema derived from the input schema; `initialSettings` moved into creative settings; `requestDigest` removed. Mechanical import moves in Story Play and the API. |
| Related   | the Stories README source map and entry-point text. The REQUIREMENTS compatibility list ("the `/schemas` list and creative-settings shapes") already names `/schemas`, so it is unchanged.                                                                               |

## Outcome

| Before                                                                                                                                                                                                                                                                                               | After                                                                                                                                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The root re-exported the browser-safe limits, invention options, creative-settings input schema, `expandPreset` and their types, duplicating `./schemas`. It also exported helpers: `deriveAlias`, `slugify`, `resolveEffectiveSettings`, `storedCreativeSettingsSchema` and `creationOriginSchema`. | The root exports the operations, participant checks, `lockStoryRoot`, the two refusals and their input, capture and result types. The browser-safe definitions live only in `./schemas`.                              |
| `configuration/creative-settings.ts` forwarded `schemas.ts` exports, and `stories/schemas.ts` imported through it and re-exported `STORY_LIMITS`.                                                                                                                                                    | Every module imports browser-safe definitions from `schemas.ts`.                                                                                                                                                      |
| `storedCreativeSettingsSchema` repeated the input schema's fields.                                                                                                                                                                                                                                   | `creativeSettingsInputSchema.extend({ inventionCeiling: inventionSchema, locks: locksSchema })`: still strict, with a required ceiling and the same locks rule and inferred type.                                     |
| `initialSettings` lived in `create-story.ts` and took the whole origin.                                                                                                                                                                                                                              | It lives beside `validateSettings` and `resolveEffectiveSettings`, takes only the prepared release's ceiling, values and locks, and keeps its order and results. Creation passes the origin only when it is prepared. |
| `requestDigest` existed only for tests; comments said a client could not occupy the managed collection's operation id.                                                                                                                                                                               | Tests compose `intentDigest(requestIntent(...))` as production does. The comments now say the label separates domains and reserves nothing, because the derivation is public.                                         |
| `keySchema`'s neighbours (`titleSchema`, `directionSchema`, `referenceSchema`, `referencesSchema`) were exported with no importer.                                                                                                                                                                   | Module-private. `keySchema` stays exported because a unit test imports it.                                                                                                                                            |

**Removed root exports:**

- implementation helpers: `deriveAlias`, `slugify`, `resolveEffectiveSettings`, `storedCreativeSettingsSchema`, `creationOriginSchema`;
- now only in `./schemas`: `STORY_LIMITS`, `CREATIVE_SETTINGS_LIMITS`, `INVENTION_DOMAINS`, `INVENTION_LEVELS`, `INVENTION_PRESETS`, `creativeSettingsInputSchema`, `expandPreset`, and the types `CreativeSettingsInput`, `Invention`, `InventionDomain`, `InventionLevel`, `InventionPreset`.

**Migrated callers:** `apps/api/src/modules/stories/catalogue.controller.ts`, `packages/domain/story-play/src/commands/quotes.ts` and `packages/domain/story-play/test/unit/prepared.test.ts`. Package-local tests and fixtures now import from the modules that define each symbol.

**Kept:** all three entry points; every `/db` and `/schemas` export; `saveConfiguration`, `removeMember`, `setCapabilities` and `createStory`. Also unchanged:

- the STORIES-01 transaction and refusal boundary (phase comments only);
- the creation savepoint;
- intent v2 canonicalization, digest and identity derivation;
- prepared-origin parsing, which still lets an unknown lock reach the named `unsupported-lock` refusal.

## Proof

| Check                                                                                                                     | Result                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stories typecheck; build                                                                                                  | PASS                                                                                                                                                     |
| Stories unit                                                                                                              | PASS 42/42. One witness was added: the stored schema refuses a missing ceiling, missing locks and an unknown key, which guards the `.extend` derivation. |
| Stories native integration, owned disposable PostgreSQL 18 (removed afterwards)                                           | PASS 34/34, including both STORIES-01 witnesses                                                                                                          |
| Emitted entry points                                                                                                      | Root: 9 functions and 2 classes. `./schemas` still requires only `zod` and `@offscreen/storyteller/schemas`. `./db` is unchanged.                        |
| Story Play typecheck (src and tests); focused unit `prepared`, `quote`, `launch`, `commands`, `execution-mode`            | PASS; 32/32                                                                                                                                              |
| API typecheck; `collections`, `problem-details`, `dev-stories`, `story-routes` (includes `GET creative-settings/options`) | PASS; 21/21 and 8/8                                                                                                                                      |
| ESLint on changed files                                                                                                   | PASS                                                                                                                                                     |
| `pnpm check:structure` (after `--prune`)                                                                                  | PASS against `c359f5b92`. One `complexity` entry for `create-story.ts` was pruned.                                                                       |

**Footprint** (`repo:footprint --base origin/main`): code and config +82/−116 (Stories −31, Story Play −3, API 0); tests +35/−25; docs +12/−5. Stories `src` went from 2,270 to 2,239 lines.

**Retained hot spots:**

- `appendRevision` (STORIES-01 M01): kept whole, with phase comments.
- `createStoryInTransaction`: 128 lines, up from 125 because the call to `initialSettings` now spans three formatted lines. It is a single savepoint, and splitting it would scatter the order of its provisional writes.
- `initialSettings`: complexity 11 in its old place. That included choosing the prepared origin, which now happens at the call site, so it is moved, not removed.
- Story Play `quotes.ts`: 491 lines, inherited and outside this Change.

## Carried

- **M01** (review): `createStoryInTransaction` and `appendRevision` stay long; accepted structural debt. No cosmetic extraction or separate refactoring Change.
- **M02** (review): the publicly derivable managed collection key that shares the actor's collection namespace is recorded as an investigation lead in the [Stories README known gaps](../../../../../../packages/domain/stories/README.md#known-gaps); no redesign.
- The initial Stories requirements and simplification programme closes with this Change. Erasure and retention, lifecycle, participation reads and list performance stay with their canonical owners: the README known gaps and the player-data-lifecycle gate.

**Final tree:** reconciled with `main` `3814e639e`, which added only MON-REP-01 (monitoring scripts and records, outside every Stories dependency). On the final tree: Stories typecheck PASS, unit 42/42, `check:structure` PASS. Native integration 34/34 ran on the candidate; Stories code is unchanged since, with only documentation and records added.
