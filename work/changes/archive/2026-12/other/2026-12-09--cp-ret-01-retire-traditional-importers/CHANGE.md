# CP-RET-01 | Retire the traditional world, rule and start importers

**State:** Done at source scope (2026-12-09). ChatGPT independent built-result [review](REVIEW.md) ACCEPT of candidate `4907944bff70bbe9ce7aa3470d8d01ae1c519fc3` (baseline `373a7b5cf`, inspected main `53090524f`; no Critical or High findings; L01 and L02 applied below; local execution and the exhaustive reverse-consumer census not independently reproduced). Plan `8fae9d455` was found READY by the same reviewer. Squash-joined to `main` at `d3175891b` ([archive ledger](../../README.md)).
**Kind:** implementation (retirement), compact direct route: one agent investigates, builds and tests; one independent review of the result before the join.
**Authority:** owner decision 2026-12-09, option B ([CP-REQ-01](../2026-12-09--cp-req-01-content-packages-requirements/CHANGE.md)). Requirements: the [Content Packages set](../../../../../../packages/domain/content-packages/README.md#requirements). No new Design.
**Integration:** `main`. Branch `change/cp-ret-01-retire-traditional-importers`, refreshed from `main` by merge.

## Outcome

Content Packages keeps the production starter release and loses the traditional world, rule and start v1 importers. Release identities, digest formats, pin resolution and every listed requirement are unchanged. The product intent for reusable worlds, rule packages, authored starts and invention ceilings stays with its product pages.

## Removal map

| Path or symbol                                                                                                                          | Disposition                                 | Reachability evidence (at `57d4fe32e`)                        |
| --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------- |
| `src/world/{import,schema}.ts`                                                                                                          | Delete                                      | Importer tests only                                           |
| `src/rules/{import,schema}.ts`                                                                                                          | Delete                                      | Importer tests only                                           |
| `src/start/{import,schema}.ts`                                                                                                          | Delete                                      | Importer tests only                                           |
| `src/shared/markdown-metadata.ts` (`stableNamespacedDocumentId`, `markdownTitle`, `markdownSections`)                                   | Delete                                      | Importers only                                                |
| `src/shared/markdown-section.ts` (`selectCompleteMarkdownSection`, `MarkdownSection`)                                                   | Delete                                      | No consumer anywhere; recheck with `git grep` at construction |
| `src/shared/document-schema.ts`: `documentAuthoritySchema`, `documentVisibilitySchema`, `markdownSectionSchema`                         | Delete                                      | Importers only                                                |
| `src/index.ts`: all exports of the items above (world, rule, start, Markdown, ID, authority and visibility)                             | Delete                                      | No consumer outside the package                               |
| `test/imports.test.mjs`                                                                                                                 | Delete                                      | Importer behavior only                                        |
| `test/source-files.test.mjs`: importer imports, `maximumDescriptorBytes`, the descriptor helpers and the two rule/start directory tests | Delete; keep the two `readSourceFile` tests | Importer behavior only                                        |
| `eslint-suppressions.json` entries for the four deleted files                                                                           | Remove with `pnpm check:structure --prune`  | Debt leaves with its file                                     |

**Kept:** `src/narrative-start/**`, `src/starter-templates/**`, `src/starter-release/**`, `src/shared/source-files.ts`, and `contentHashSchema` and `logicalDocumentPathSchema` in `document-schema.ts` (used by the starter schemas) with their current exports. `INVENTION_DOMAINS` and `INVENTION_LEVELS` stay exported (Story Play's equality test). No surviving folder is renamed.

**Documentation in this Change:** the package README drops "Existing implementation pending retirement" and the importer rows in the source layout and API tables. `docs/runbooks/content-package-authoring.md` loses the importer paragraphs and limits and keeps the starter release section.

**Out of scope:**

- Starter hardening (the README known gaps).
- Exports with no consumer that the starter code still uses (`contentHashSchema`, `logicalDocumentPathSchema`, starter schemas and limits): a Knip lead for that later work.
- The dead `.json` and reserved-name branches of `logicalDocumentPathSchema`, which the narrative `documents/*.md` refinement already excludes.
- Authored fixtures `content/{worlds,rules,starts}`, `NOTICE.md` and licensing text stay.
- Design drafts that cite the old source keep their bytes. Their standing was checked: `game-domain-decomposition/E1-DRAFT.md` is historical and superseded; `campaign/E1-DRAFT.md` and `library/E1-DRAFT.md` are superseded by their folders' current candidates, and their source facts are bound to a named baseline; `game-domain-decomposition/E1-REVISED.md` and `E2-CONSOLIDATED.md` state proposed ownership, not current source. The active DOM-D01 E3 candidate (`E3-STORY-PLAY-RECONSTRUCTION.md` §target tree: "existing starter/world/rule material") is under focused review and is not edited here; its planner reconciles the wording.

## Remaining references that stay

None of these import a removed symbol, so the build is unaffected. They are left to a separately owned infrastructure scope.

- `infra/verification/release-acceptance/content-bootstrap/{build.sh,Dockerfile}` builds `@offscreen/content-packages` and copies `content/{worlds,rules,starts}`; its entrypoint only reports the retired importer. The build still succeeds.
- Other content-bootstrap references:
  - `infra/images/distribution/kind-image-loader{,.test}.mjs` (image aliases);
  - `infra/environments/release/owned-app-resources.json` (`lab-content-bootstrap` namespace);
  - `infra/environments/release/content.mjs`;
  - `infra/verification/fixtures/document-access/credentials.mjs` and `infra/verification/source/test/{object-storage-bootstrap-split,volume-guard}.test.mjs`;
  - `scripts/repo-tools/stack.mjs:138`;
  - `docs/runbooks/kubernetes-content-bootstrap.md` and its row in `docs/runbooks/README.md`.

**Separately owned infrastructure scope (not commissioned):** retire the content-bootstrap image, Jobs, namespace preservation, image aliases, smoke and credential fixtures and their runbook, and decide whether `content/{worlds,rules,starts}` stay as fixtures. It needs explicit owner authorization; live namespaces, Jobs and objects are never deleted on the strength of this Change. A pre-existing failure belongs there too: `object-storage-bootstrap-split.test.mjs` "content bootstrap runbook requires existing store and gates smoke" fails on `main` `444f66b69`.

## Collisions

- Open lint and toolchain branches edit files in this scope: `change/dev-07f-batch-2-control-flow` (`src/world/{import,schema}.ts`), `change/dev-07f-batch-4-structural-enforcement` (`src/shared/source-files.ts`), `change/DEV-05A-typescript-node` (`tsconfig.json`) and `change/dev-watch-loop` (`package.json`). Whichever joins second resolves; a deleted file wins over a lint edit to it, and later joins must not resurrect a deleted file (review L02). This section is the standing notice to those branches' owners and to the DOM-D01 E3 planner (see Out of scope).
- `work/changes/open/monorepo-engineering/dev-07c-5-eslint-standard-remaining/INVENTORY.md` cites `test/source-files.test.mjs` by line; it is revision-bound evidence and is not edited.

## Proof

Provider-free and local. Rebuild from a clean `dist`, so that stale `dist/world` output cannot satisfy an import.

| Gate                     | Check                                                                                                                                                                                                                                           |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1 consumers             | `git grep` for every removed symbol and path outside `work/` and the package finds nothing                                                                                                                                                      |
| P2 starter behavior      | `pnpm exec turbo run test --filter=@offscreen/content-packages --force`: release read, listing, exact pin, stale pin, edited-byte refusal, unrecorded and delisted items, symlinked body, templates and narrative-start cases                   |
| P3 digests               | `starter-content.test.mjs` (SCP discriminator and real release read) passes; `git diff --exit-code main -- content/` is empty                                                                                                                   |
| P4 read safety           | The kept `readSourceFile` tests: traversal, final, ancestor and inner symlinks, directory, exact and exceeded byte limits                                                                                                                       |
| P5 transferred witnesses | Three new cases, about 25 test lines: a starter descriptor that is not UTF-8 or not JSON refuses the release; a starter body above 256 KiB refuses the release through the reader; a narrative document path `documents/../START.md` is refused |
| P6 consumers compile     | `pnpm exec turbo run typecheck --filter=@offscreen/api --filter=@offscreen/story-play`, and Story Play unit tests (including the vocabulary equality test)                                                                                      |
| P7 controls              | `pnpm lint:deps`, `pnpm check:structure` (with `--prune` for the suppression entries) through the pre-push gate; no control, threshold or suppression added or raised                                                                           |
| P8 footprint             | `pnpm repo:footprint --base main`, reported in the receipt                                                                                                                                                                                      |

Not transferred, because the behavior is retired: the 8 MiB aggregate and 4 MiB descriptor limits, the activation-class, license and orientation rules, document IDs and the world-directory skip.

## Expected footprint

About 1,600 lines removed: roughly 1,060 source lines (987 in the deleted files, about 55 in `index.ts`, about 20 in `document-schema.ts`), roughly 520 test lines (`imports.test.mjs` 286, about 230 in `source-files.test.mjs`) and about 25 suppression lines. About 25 test lines added. No new file, helper or abstraction.

## Construction receipt (2026-12-09)

Source commit `6a26f8e03`, refreshed with `main` `373a7b5cf`. Reachability rechecked at `main` `4af8e6438`: no removed symbol or path is imported outside the package (two data-field hits, `startPackageId` in a fixture and `startPackage` in a trace script, are not imports).

| Gate                | Result                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1 consumers        | PASS (above)                                                                                                                                                                                                                                                                                                                                                                             |
| P2 starter behavior | PASS: `turbo run test --filter=@offscreen/content-packages --force` 16/16, built from an empty `dist` (no `dist/world`, `dist/rules` or `dist/start` produced)                                                                                                                                                                                                                           |
| P3 digests          | PASS: real-release test passes; `git diff origin/main -- content/` empty                                                                                                                                                                                                                                                                                                                 |
| P4 read safety      | PASS: both `readSourceFile` tests kept unchanged                                                                                                                                                                                                                                                                                                                                         |
| P5 transfers        | PASS: added to `starter-release.test.mjs` (non-UTF-8 and non-JSON `releases.json`; body of 256 KiB + 1) and `narrative-start.test.mjs` (`documents/../START.md`, supplied in the file map so only the path rule refuses it)                                                                                                                                                              |
| P6 consumers        | Typecheck PASS: `turbo run typecheck` for API and Story Play, 19/19 tasks. Story Play unit suite FAIL, 408/413. Comparative regression check PASS: the 5 failures (live admission deadline and caps, lost and sponsored authority, current facts under the lock) fail identically on `main` `373a7b5cf`; they stay with Story Play's existing owner. The vocabulary equality test passes |
| P7 controls         | PASS: `lint:deps` 0 errors, 40 warnings, none in this package (its 3 earlier errors were an unbuilt API in the fresh worktree); `check:structure --prune` removed only the four deleted files' suppression entries; no control changed                                                                                                                                                   |
| P8 footprint        | `repo:footprint --base origin/main`: code −1,064, tests +27/−521, docs +6/−13, suppressions −29, this packet +78                                                                                                                                                                                                                                                                         |

Not blocking: Knip lists the starter exports with no production consumer (`contentHashSchema`, `logicalDocumentPathSchema`, the invention vocabulary, starter schemas, formats and limits), deferred above to the hardening work. The four lint and toolchain branches under Collisions were not notified directly: their owning sessions could not be identified, so this packet's Collisions section is the notice.
