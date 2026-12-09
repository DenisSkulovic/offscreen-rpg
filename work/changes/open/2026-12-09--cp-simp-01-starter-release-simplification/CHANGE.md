# CP-SIMP-01 | Simplify and complete the starter release

**State:** proposal. Construction does not start until the ChatGPT planner settles the exact scope, including the decisions below.
**Kind:** implementation, compact direct route: one agent builds and tests; one independent review of the result before the join.
**Authority:** the [Content Packages requirement set](../../../../packages/domain/content-packages/README.md#requirements), its known gaps and its two **Needs clarification** items. It follows CP-RET-01, landed at `d3175891b`. No new Design.
**Integration:** `main`, from `731a4be87`. Branch `change/cp-simp-01-starter-release-simplification`.

## Outcome

`readStarterRelease` stays the only production entry point. It refuses every release that the requirement set or a launch would refuse. Its values cannot be changed by a consumer. Its reads and memory have a stated total bound. The package exports only what consumers import.

## Census at `731a4be87`

**Production consumers** (all other imports are tests):

| Consumer                                                                 | Imports                                                      |
| ------------------------------------------------------------------------ | ------------------------------------------------------------ |
| API `bootstrap/story-runtime.ts`                                         | `readStarterRelease`                                         |
| API catalogue controller, Story Play providers, `launch.ts`, `quotes.ts` | type `StarterRelease`                                        |
| Story Play `prepared-opening.ts`                                         | types `StarterPin`, `StarterRelease`                         |
| Story Play `verify-prepared.ts`                                          | `narrativeStartDigest`, types `StarterPin`, `StarterRelease` |

**Test-only consumers outside the package:** Story Play's `test/fixtures/starter.ts` (`readStarterRelease`, `PreparedNarrativeStart`) and `test/unit/prepared.test.ts`, which checks that the mirrored `INVENTION_DOMAINS` and `INVENTION_LEVELS` equal Stories' values.

**Exports no outside code imports**, 27 of 37. The remaining unimported types (`PinResolution`, `TemplateSummary`, `ExperienceSummary`, `PreparedTemplate`, `PreparedNarrativeDocument`) are the public shape of `StarterRelease` and stay.

- `contentHashSchema`, `logicalDocumentPathSchema`
- `INVENTION_DOMAINS`, `INVENTION_LEVELS` (only the mirror test uses them)
- `experienceDescriptorSchema`, `inventionDomainSchema`, `inventionLevelSchema`, `narrativeStartFormat`
- types `ExperienceDescriptor`, `InventionDomain`, `InventionLevel`
- `validateNarrativeStart`, `validateTemplates`, `templateDigest` (only the package's own tests use these)
- `maximumTemplateTextUnits`, `starterTemplatesFormat`, `templateCatalogueSchema` and type `TemplateCatalogue`
- `starterReleaseInventorySchema`, `starterReleaseKindSchema`, `starterReleasesFormat` and types `StarterReleaseInventory`, `StarterReleaseKind`
- `maximumStarterBodyBytes`, `maximumStarterDescriptorBytes` (only package tests use these)
- `StarterReleaseError` and type `StarterReleaseErrorCode` (no consumer branches on the code)

**Current footprint:** source 880 lines in 9 files; tests 540 lines in 5 files, plus fixtures.

## Proposed changes

1. **Listed completeness.** After reading, refuse any listed inventory entry with no matching current item. Use a new code `release-incomplete`, beside `release-unrecorded` and `release-mismatch`. A missing `experiences/` directory gets a named refusal instead of a raw `ENOENT`. About 12 lines in `read.ts`.
2. **Stable values.** Freeze every returned value deeply at read time: summaries, prepared templates and experiences, and their nested arrays and records. This needs one small recursive `Object.freeze` in `read.ts`. Return types become `readonly` so the compiler also rejects mutation. Story Play's clone-and-rehash before publication stays, because it verifies the bytes it holds. With the values frozen, launch and quote can take the metadata from the held value. About 15 lines, plus type edits.
3. **Aggregate bound and read allocation.**
   - Add release-wide engineering-policy limits, checked as reads happen: total bytes read and number of experiences. The values are decision D1.
   - `readSourceFile` allocates its buffer from the opened file's size (`min(size, limit) + 1`), not from the limit. It keeps the read-until-EOF check, so a file that grows during the read is still refused.
   - The returned slice stops pinning a 256 KiB allocation for each small file.
   - About 10 lines.
4. **Stories validation contracts, with no new package.**
   - Content Packages imports Stories' existing browser-safe `@offscreen/stories/schemas`, which Story Play already uses:
     - `INVENTION_DOMAINS` and `INVENTION_LEVELS`
     - `inventionSchema` and `INVENTION_PRESETS`
     - `CREATIVE_SETTINGS_LIMITS.locks` and `STORY_LIMITS.directionUnits`
   - Release validation then refuses an unknown preset, duplicate locks, `START.md` above the direction bound, and NUL in a title, summary or intention.
   - Delete the local mirror and `maximumTemplateTextUnits`, and Story Play's equality test with them. There is then one owner and nothing to compare.
   - About −35 and +15 lines. Decision D2 covers the new dependency edge.
5. **Historical inventory verification.** Add a repository check that compares `content/starter/releases.json` with the copy on the integration target. Every recorded `(kind, key, version)` must keep its digest; `listed` may change; new entries may be added. Placement is decision D3.
6. **Retire unneeded exports and legacy schema branches.**
   - `index.ts` keeps:
     - `readStarterRelease` and `narrativeStartDigest`;
     - types `StarterRelease`, `StarterPin`, `PinResolution`, `TemplateSummary`, `ExperienceSummary`, `PreparedTemplate`, `PreparedNarrativeStart` and `PreparedNarrativeDocument`;
     - `StarterReleaseError` with its code type, if D4 keeps them.
   - All other exports are removed, and package tests import from module paths in `dist`, as `source-files.test.mjs` already does.
   - `logicalDocumentPathSchema` loses its dead `.json` and reserved-name branches. It becomes the narrative `documents/*.md` path rule in `narrative-start/schema.ts`.
   - `document-schema.ts` keeps only `contentHashSchema`, or `contentHashSchema` moves into `inventory.ts` and the file goes.
7. **Documentation.** In the package README:
   - Clear the five known gaps and the two **Needs clarification** rows.
   - Remove `(not built)` from listed completeness, stable values and historical verification.
   - Add the aggregate limits to the engineering-policy table.

## Decisions for the planner

| #   | Decision                                                              | Recommendation                                                                                                                                                                                                                                                                                                                                                                                                |
| --- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Aggregate limit values                                                | At most 8 MiB read per release and at most 64 experiences, as engineering policy. Today's release is 72 KiB with one experience, so this leaves wide headroom while bounding the current worst case of about 3.4 GiB.                                                                                                                                                                                         |
| D2  | Content Packages depends on `@offscreen/stories` for `./schemas` only | Accept. It is the owner's published browser-safe contract and creates no cycle. Cost: content-packages builds after Stories and its workspace dependencies. The content-bootstrap image prunes a larger graph; it is retired separately.                                                                                                                                                                      |
| D3  | Boundary for the historical check                                     | Add a package test that reads the target's inventory with `git show <base>:content/starter/releases.json`. The base comes from an environment variable and defaults to `origin/main`. If the base is missing, as in a shallow clone, the test fails instead of skipping, so CI must fetch the base. The alternative, a step in the join's structure gate, is a control change, so this Change cannot make it. |
| D4  | Keep `StarterReleaseError` as the public refusal type                 | Keep. The README names its codes as the refusal contract, and the API's boot failure is the consumer. Knip will list the error until a consumer branches on the code.                                                                                                                                                                                                                                         |

## Proof

Provider-free and local.

| Gate             | Check                                                                                                                                                                                                      |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Positive         | Real release reads and its digests are unchanged (`starter-content.test.mjs`); `git diff main -- content/` is empty; exact pins resolve                                                                    |
| Completeness     | A listed entry whose item is deleted gives `release-incomplete`; a missing `experiences/` gives the named refusal; a delisted absent item still reads                                                      |
| Stable values    | Assigning to a summary, a prepared field, a nested array or the invention record throws in strict mode, and a second read through the release is unchanged                                                 |
| Bounds           | A release one byte over the total, or one experience over the count, is refused. A small file allocates its own size: buffer `byteLength` equals file size plus one. Growth during a read is still refused |
| Stories contract | Unknown preset, duplicate lock, `START.md` at 24,001 units, and NUL in a title, summary or intention are each refused; values at the bound are accepted                                                    |
| Historical       | The check passes for the real release. It fails for a changed recorded digest and for a removed entry. It passes for delisting and for a new version                                                       |
| Consumers        | API and Story Play typecheck; the Story Play unit suite stays at its current baseline, with its 5 known failures unchanged and the equality test removed                                                   |
| Controls         | `pnpm lint:deps`; `pnpm check:structure`, with `--prune` only; no control, threshold or suppression added                                                                                                  |
| Footprint        | `pnpm repo:footprint --base main`                                                                                                                                                                          |

## Expected footprint

- Source: about 880 → 870 lines. Roughly −60 from exports, the mirror and the legacy path branches; +50 from completeness, freezing, aggregate bounds and the Stories checks.
- Tests: about +90 adverse cases, minus the 15-line equality test.
- No new package, helper module or abstraction beyond the freeze function and the historical test.

## Out of scope

- Content-bootstrap infrastructure, authored `content/{worlds,rules,starts}` and `NOTICE.md`.
- The 5 Story Play unit failures, which stay with their owner.
- Reusable worlds, rule packages and authored starts as product capabilities.
- Renaming folders.
