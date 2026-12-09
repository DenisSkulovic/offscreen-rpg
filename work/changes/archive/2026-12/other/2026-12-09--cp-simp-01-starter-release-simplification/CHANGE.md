# CP-SIMP-01 | Simplify and complete the starter release

**State:** Done (2026-12-09); closes the Content Packages renewal. ChatGPT independent built-result [review](REVIEW.md) ACCEPT of candidate `92a85e15c0ceb88b2f5052ff512c73074deba3e8` (baseline `c359f5b92`, inspected main `5cbf03f2a`; no Critical or High findings; local execution not independently reproduced). Closure corrections 1 and 2 applied; 3 kept as stated below. Squash-joined to `main` at `f9758239e` ([archive ledger](../../README.md)).
**Kind:** implementation, compact direct route: one agent builds and tests; one independent review of the result before the join.
**Authority:** the [Content Packages requirement set](../../../../../../packages/domain/content-packages/README.md#requirements). The ChatGPT planner released construction against proposal `b2761c3b6` (inspected main `3a7b49f53`) with the binding resolutions below. It follows CP-RET-01, landed at `d3175891b`. No new Design.
**Integration:** `main`. Branch `change/cp-simp-01-starter-release-simplification`, refreshed from `main` `c359f5b92` by merge.

## Outcome

`readStarterRelease` and `narrativeStartDigest` stay the only production operations. The reader refuses every statically invalid authored release, including what Stories would refuse; it does not guarantee that every launch is eligible. Returned values cannot be changed by a consumer. Reads have a release-wide bound and allocate only what a file holds. Inventory history has an explicit repository check.

## Planner resolutions

- **D1, resource policy.**
  - 32 MiB of authored input per release and at most 64 experience directories; the per-file limits stay.
  - The reader keeps one remaining-byte budget across every read. Each read gets the smaller of the budget and its own limit, and is charged its actual bytes.
  - Experience directories are enumerated as a stream and refused at the 65th. A symlinked `experiences/` is refused before enumeration.
  - `readSourceFile` allocates `opened.size + 1` and refuses any read whose byte count differs from the opened size. This protects a trusted, stable directory; it is not hostile-filesystem security.
- **D2, Stories owns the shared semantics.**
  - A runtime dependency on `@offscreen/stories`, through `./schemas` only. No local vocabulary, and the Story Play equality test is removed.
  - Validation refuses:
    - unknown presets, and a named preset whose recommendation differs from its expansion under the maximum;
    - above-ceiling recommendations, and duplicate or unsupported locks;
    - `START.md` and template text above the direction bound;
    - NUL and lone surrogates in descriptor text;
    - versions outside 1 to 2,147,483,647.
  - The narrower title and summary limits stay. The v1 digest spells out its domain order.
- **Listed completeness.** Every listed entry must match a validated item with the same `(kind, key, version)` (`release-incomplete`). Delisted entries need no files. A missing `experiences/` gets a named refusal, and other errors propagate.
- **Stable values.** One deep freeze of the prepared data and summaries before the release is exposed, and `readonly` public types. Story Play keeps its clone and re-verification.
- **D3, history.** An explicit, uncached command, `verify:history <baseline>`, which uses `git show` without a shell. Its comparison logic is tested on supplied inventories. It is not part of the package test task. A missing baseline is a failure.
- **D4, exports.**
  - Keep `StarterReleaseError` (with `release-incomplete`), the two operations and the types that make up `StarterRelease`.
  - Remove the other barrel exports, and the dead JSON and reserved-name path branches.

## Changes

| Path                                         | Change                                                                                                                                                                                                                           |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/starter-release/read.ts`                | Byte budget, streaming `opendir` enumeration with the count bound, `lstat` refusal of a missing or symlinked `experiences/`, identities matched for completeness, `deepFreeze`, `readonly` summaries; limits made module-private |
| `src/starter-release/inventory.ts`           | `inventoryIdentity`, `requireListedItems`, `release-incomplete`, shared key, version and hash schemas; format and kind schema private                                                                                            |
| `src/starter-release/history.ts` (new)       | `inventoryHistoryProblems(earlier, current)`                                                                                                                                                                                     |
| `scripts/verify-history.mjs` (new)           | The `verify:history` command                                                                                                                                                                                                     |
| `src/shared/source-files.ts`                 | Allocation from the opened size; size-change refusal; the limit is named in the refusal                                                                                                                                          |
| `src/shared/document-schema.ts`              | `contentHashSchema`, `starterKeySchema`, `releaseVersionSchema` and `humanTextSchema`; the general path schema is removed                                                                                                        |
| `src/narrative-start/schema.ts`              | Stories' `inventionSchema`, presets and lock bound; the lock pattern is derived from Stories' domains; unique locks; the `documents/*.md` path rule; descriptor text checks                                                      |
| `src/narrative-start/validate.ts`            | Preset expansion and ceiling checks through Stories' `expandPreset` and `rank`; the `START.md` direction bound; an explicit v1 domain order in the digest; `readonly` types; takes the parsed descriptor (no second parse)       |
| `src/starter-templates/{schema,validate}.ts` | Shared schemas; Stories' direction bound; takes the parsed catalogue; the unreachable lone-surrogate check on fatally decoded UTF-8 is removed; `templateDigest` is private                                                      |
| `src/index.ts`                               | 12 exports, down from 37                                                                                                                                                                                                         |
| `package.json`, `pnpm-lock.yaml`             | `@offscreen/stories` `workspace:*`; `zod` 4.6.5 → 4.6.7, matching Stories and Storyteller so that one Zod instance composes their schemas; `verify:history` script. No other pin changes                                         |
| Story Play tests                             | The equality test is removed; the tamper fixture types its `structuredClone` copy as a writable `HeldCopy`; one integration call copies `locks`                                                                                  |
| Package README, authoring runbook            | The requirements, bounds, history obligation and exports reconciled; all five known gaps and both **Needs clarification** rows are closed                                                                                        |

## Construction receipt (2026-12-09)

Source commit `46eae2840`, on `main` `c359f5b92`.

| Gate             | Result                                                                                                                                                                                                                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Package tests    | PASS: `turbo run test --filter=@offscreen/content-packages --force` from an empty `dist`, 29/29 (was 16)                                                                                                                                                                                                                                    |
| Real release     | PASS: the discriminator and exact digest test is unchanged; `git diff origin/main -- content/` is empty                                                                                                                                                                                                                                     |
| Bounds           | PASS: exactly 32 MiB reads and one more byte is refused; 64 experiences read and a 65th directory is refused during enumeration; a 10-byte file allocates 11 bytes; growth and shrinkage are refused through a deterministic `FileHandle.stat` mock, with no timing race                                                                    |
| Completeness     | PASS: a deleted listed item, or a listed v2 beside a present v1, gives `release-incomplete`; a delisted absent v2 reads; a missing or symlinked `experiences/` is refused by name                                                                                                                                                           |
| Stable values    | PASS: mutations of summaries, template text, documents, intentions, invention records, locks and the profile pin throw `TypeError`, and later reads are unchanged                                                                                                                                                                           |
| Stories contract | PASS: unknown preset, preset mismatch, duplicate or unsupported lock, `START.md` at 24,001 units and NUL or lone surrogates in every descriptor text field are refused; values at the bounds and matching presets are accepted; versions 0, 1.5 and 2,147,483,648 are refused and 2,147,483,647 is accepted                                 |
| History          | PASS: comparison tests (delist and append pass; changed digest and removed identity fail; an invalid inventory throws). `pnpm --filter @offscreen/content-packages verify:history 3a7b49f53` and `… origin/main` (`c359f5b92`) both exit 0. An unknown ref, or a baseline before the inventory existed (`6835a6d5a~1`), exits 1             |
| Consumers        | Typecheck PASS, 20/20 tasks (API, Story Play, content-packages). Story Play unit suite FAIL, 407/412; comparison with main PASS: the same 5 tests (live admission deadline and caps, current facts under the lock, lost and sponsored authority) fail on `main` `c359f5b92`, 408/413 there; the one test fewer is the removed equality test |
| Controls         | `lint:deps` 0 errors; ESLint clean on changed files; `check:structure --prune` PASS, with no suppression change; `readStarterRelease` is 101 lines, still over 60 but down from 111                                                                                                                                                         |

**Dependency closure.** At runtime the package loads only `@offscreen/stories/schemas` and, through it, `@offscreen/storyteller/schemas`. The installed and pruned closure grows. `turbo prune @offscreen/content-packages --docker`, which the content-bootstrap build uses:

- workspace packages: 2 before (content-packages, config); 7 after (adding stories, storyteller, db, text-versioning, document-collections);
- third-party lockfile packages: 449 → 615.

The content-packages build now waits for 5 upstream builds. Infrastructure was not modified.

**Footprint** (`repo:footprint --base origin/main`):

- Production source: 880 → 948 lines, plus the 43-line command. This is above the proposal's estimate of about 870. The difference is the explicit `readonly` interfaces, the shared descriptor schemas, the history module and the enumeration bound.
- Tests: 540 → 963 lines.
- Docs: +34 / −31.
- Public exports: 37 → 12.

**Remaining.**

- Knip, which does not block here, lists `scripts/verify-history.mjs` and `history.ts` as unused. The command is not a Knip entry, and naming it in `knip.json` would be a control change. Knip also lists the `dist`-consumed exports.
- The `readStarterRelease` size finding is inherited and reduced, not cleared.
- Content-bootstrap infrastructure and the 5 Story Play failures stay with their owners.

## Integration receipt

The branch was refreshed by merge to `main` `9746cfb4b`, through STORIES-02 and STO-PUB-01. STO-PUB-01 changed Storyteller internals, not its `./schemas` entry. STORIES-02 had changed the import path of the equality test that this Change removes; that was the only conflict, and it was resolved by keeping the removal. STORIES-02's other changes and Stories' `./schemas` contract are intact, and the lockfile differs from `main` only by this Change's three lines.

On the merged tree:

- content-packages 29/29, uncached from an empty `dist`;
- typecheck 20/20 (API, Story Play, content-packages);
- Story Play `prepared.test` 4/4;
- Story Play unit suite FAIL 407/412: the same 5 tests as at `c359f5b92`, with none added by target drift;
- `verify:history origin/main` exit 0 at `9746cfb4b`;
- `content/` unchanged;
- `lint:deps` 0 errors;
- the target structure gate passes.

**Closure corrections.** The runbook's starter verification uses `--force` and keeps the cached-result limitation. The README separates the frozen release-owned data from the fresh resolution wrappers.

**Kept, separately owned:**

- the inherited `readStarterRelease` size finding;
- Knip's lack of an entry for `verify:history`;
- retirement of the content-bootstrap infrastructure;
- automated historical inventory enforcement, if commissioned;
- the 5 Story Play failures.

No further Content Packages simplification successor is planned.
