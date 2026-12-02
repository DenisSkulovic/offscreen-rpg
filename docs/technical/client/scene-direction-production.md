# Storyteller art direction | Bounded author → publication → reader target

**Authority (selected, conditional, 2026-11-17):** a bounded **author → publication → reader** target for optional scene atmosphere. Design is approved for investigation only. **No automatic provider-writing change is approved**; this page authorizes **no model call**. The exact production seam and spend policy still require a product design gate. Optional art direction never changes gameplay outcomes, eligibility, command payloads or system UI.

**Current versus proposed:** Links **A** and **B** below are **source-observed** frontend and read-projection paths with fixture evidence. Link **C** is a **dated realization**—a deterministic, server-validated publication subset writer with an optional bounded `appearanceSuggestion` field—proved by contract tests and fixtures, **not** by a live provider run, SQL publication proof or persisted roundtrip claim. Model-authored direction remains **unproven**. The [proposed publication protocol](#proposed-publication-protocol) and paid art-director path stay **unratified**. No live model authoring, historic appearance fidelity, or selected art-production pipeline is claimed here.

**Source-reading route (re-verify HEAD):** `packages/story-engine/src/stories/scene-appearance.ts` (`publicationAppearanceWrite`, `publicationSceneCandidate`), `packages/story-engine/src/storyteller/publication.ts` (`publishStorytellerResult`, consequence insert), `apps/web/src/features/play/model/live-presentation.ts` (source-matched resolve), `packages/domain/storyteller/src/tasks/result-validation.ts` and `packages/domain/storyteller/src/tasks/task-contracts.ts` (`admitOptionalAppearanceSuggestion`, `validateStorytellerResult`).

**Related owners:** [Product expression](../../product/experience/design-system-and-expression.md), [presentation runtime V1 resolver](presentation-runtime.md), [Storyteller generation and publication](../storyteller/generation-and-publication.md), and [Phase 3 art-direction study](https://github.com/DenisSkulovic/offscreen-rpg/blob/7694d4124e6227e7b6b5092ada4067a63df4b4fb/work/designs/open/player-experience-refoundation/phase-3/02-ART-DIRECTION-PRODUCER-AND-QUALITY-GATES.md).

**Immutable original (full prose):** [docs/technical/client/scene-direction-production.md](https://github.com/DenisSkulovic/offscreen-rpg/blob/c7854dda213f5fd65fe2feb0378cabaa6a4e4a90/docs/technical/client/scene-direction-production.md) at snapshot `c7854dda213f5fd65fe2feb0378cabaa6a4e4a90` (frozen blob `c5a73cd3445a6a9ab2b34d07ab82f937352d7a6b`).

## Three independently verifiable links

**A. Frontend interpreter exists.** `apps/web/src/features/play/presentation/{types,parse,resolve,contrast}.ts` define finite `ScenePresentationV1`: palette, gradients, bounded lighting, texture, two small motion roles, exact-target choices, approved media IDs. `resolveLivePresentation` in `apps/web/src/features/play/model/live-presentation.ts` consumes only a **source-matching** appearance and supports silent fallback when the directive is missing, stale or fails public schema checks.

**B. Optional saved read/projection path exists.** `packages/domain/story-interface/src/stories.ts` exposes `current.appearance` with source identities and an opaque directive. `projectStoredSceneAppearance` keeps a saved value only when the story and passage match; it drops values that fail the public schema, including an asset `src` that is not a path, `https` URL or `localhost` URL. `packages/story-engine/src/stories/reads.ts` calls that projection from `readSnapshot`. The live book resolves a match through `live-presentation.ts`. DIR01 fixture-tested the projection and the book: a matching directive can change backdrop and lighting while **prose and option ids stay the same**. A wrong passage, a missing value, or an unapproved asset leaves atmosphere off—**not** a fiction rejection, **not** a spend event, **not** an option-id change. This path is not a database seed; a model is not the source of a stored directive.

**C. Publication can store a validated scene subset (deterministic writer plus optional suggestion; no live-authoring proof).** Column `story_passage.appearance` exists (`packages/foundation/db/migrations/0002_fair_magus.sql`).

- **Gate.** `publishStorytellerResult` returns before the insert when the publication is already `published` or `stale`, and when `current.revision` is not the captured revision.
- **Write.** On the insert that does run, `publicationAppearanceWrite` (`scene-appearance.ts`) chooses `stagedDocuments.passageId` or `publicationPassageId(generationId)` and may attach `makeValidatedAppearanceForPublication`. The stored source is those server ids. The worker does not pass `internalAppearance`.
- **Accepted subset.** Only schema version `1`, a six-digit `#RRGGBB` backdrop, and lighting in `neutral`, `dim`, `diffuse` or `radiant` (`publicationSceneDirectiveV1Schema` in `packages/domain/story-interface/src/scene-publication.ts`). A candidate with another field, a non–six-digit color string, a remote URL or a caller-supplied source identity is **omitted**; the passage still publishes (**omission, not reroll**).
- **Optional suggestion.** `storytellerResultSchema` accepts an optional `appearanceSuggestion` using that same subset. `admitOptionalAppearanceSuggestion` (via `validateStorytellerResult`) **removes** a missing, null, malformed or over-budget suggestion before narration admission so the passage and offers still validate and **no repair is requested**. Over budget means JSON above **400 bytes** or **more than one** six-digit color. HTML, CSS, a freeform URL and a `genre` key are removed as malformed. Removing or stale-matching a suggestion does **not** reject valid fiction, does **not** add spend, and does **not** change option ids. A valid suggestion becomes the candidate on the consequence insert that already calls `publicationAppearanceWrite`, unless the caller passed an `internalAppearance` candidate. The transmitted provider schema omits the field (`provider-schema-projection.ts`).
- **Where appearance is absent.** An ordinary publication with no valid suggestion stores an empty appearance; the passage is unaffected. **Opening, fork, playable continuation and campaign continuation inserts still omit appearance** (`withoutAppearanceSuggestion` on opening/report contracts; continuation publication paths do not write the column).

Contract tests and deterministic fixtures prove the subset writer and admission behavior; they are **not** evidence that a model authors good direction and **not** proof of a persisted SQL roundtrip or live model output. Saved V1 appearance stays under [Selected presentation language](presentation-runtime.md#selected-presentation-language-v1). Scene tokens do not restyle a command or an error state: [Tokens](semantic-design-foundation.md#tokens-primitive-scales-and-semantic-roles-not-a-hardcoded-genre-palette).

## Product authoring policy to establish before production calls

The Storyteller may **propose** optional artistic direction tied to the exact passage; it never chooses gameplay outcomes or system UI. The first option is **same-task bounded optional style fields** if the provider schema and accepted cost envelope permit them without lowering story coherence. An independent paid art director is a separate, nondefault budgeted feature and must be compared on coherent fixtures, not enabled by instinct.

**No mandatory art direction:** a model that outputs no usable directive still publishes complete, readable prose and the legitimate current offer. A rejected or omitted directive must not trigger a reroll, new generation, charge, timeline advance or revised option. The valid Storyteller result and the optional style settle independently but share the same **committed source** at publication.

### Proposed publication protocol

**Unratified — proposed production seam only.** The six steps below are the proposed target for enabling model-backed art direction. Steps already realized by the deterministic writer are named in **First implementation proof** and in the dated sections at the end of this page. Everything else stays proposed until ratified.

1. Capture authorized story/passage/offer source and operation/settlement identity; determine whether appearance is eligible and funded.
2. Obtain a bounded style suggestion from a sanctioned task output or a deterministic test fixture—never from arbitrary CSS/HTML or an untrusted image URL.
3. Validate structured values and target identities **server-side at the actual publication boundary** before saving, and revalidate in the frontend resolver. A scene directive is auxiliary and cannot make an otherwise invalid fiction/result publish.
4. Write or associate appearance with the same published passage **atomically or via an explicitly idempotent, source-gated attachment contract**. If it arrives late, it may decorate only the matching existing passage; do not silently recolor a newer Now.
5. Current read projection contains matching approved directive/assets only; wrong story/passages/offers are rejected. History currently lacks a stored appearance projection; **do not claim historic fidelity** until a separate history read contract is designed.
6. Record source identity, schema version, validation-rejection reasons, coverage, retries and real provider cost without leaking private generated prose, prompts or asset URLs.

**First implementation proof:** DIR01 proved the provider-free projection and book render. A matching saved value can change backdrop and lighting while prose and option ids stay unchanged. DIR02 stores the subset on the consequence insert when a candidate exists. The [2026-11-19 optional suggestion](#2026-11-19-optional-suggestion) section records admission of the bounded suggestion field. `readSnapshot` can read a stored value. Inserts that receive no valid suggestion still leave the column empty. Do not describe the projection test as a persisted roundtrip. A later writer must be an explicit source-gated attachment, not a silent update of a newer passage.

**Creative quality gate (not selected):** identical unchanged prose/options in ordinary, cave, space, abstract and quiet scenes; five consecutive passages with stable story signature; bad directive and no directive; 200% text; forced colors and reduced motion—judge coherent atmosphere, no flashing full re-theme, no genre presets, exact-target choice behavior. Measured model validity, narrative coherence and costs must justify enabling model authoring.

## Exclusions / stop rules

- No paid live Storyteller calls in a deterministic bridge Change, no global default spend, no new parallel agent loop or LLM-generated HTML.
- No rich text V2 score, automatic media generation or historical appearance storage in the V1 bridge Change.
- No new backend endpoint or schema migration simply for an aesthetic experiment unless a separately approved Change explicitly authorizes it.
- If model-authored direction deteriorates narration or fails security/identity/cost gates, keep deterministic/fixture capability and record **not adopted**, rather than force the feature.

This page is a **target for phased exploration**, not evidence that the full production pipeline exists. Work selection remains under the [Change queue](../../../work/changes/README.md).

## 2026-11-18 deterministic writer

**Dated realization; contract and fixture evidence only, no provider proof.** DIR02 stores the optional server-validated scene subset described under link **C** on the same publication insert. A duplicate or stale generation still returns before that insert. [Historical writer blueprint](https://github.com/DenisSkulovic/offscreen-rpg/blob/ce2248fd64fff53ed0a2801496786cd2e590abbc/work/designs/open/backlog-convergence-2026-11-18/DIR02-WRITER-BLUEPRINT.md) (superseded coordination; the current contract is this page). SQL publication of a row was not executed in that packet. Contract tests and the book fixture cover the subset only—not live authoring.

## 2026-11-19 optional suggestion

**Dated realization; admission-contract evidence only, not live authoring and not a spend decision.** A generation result may include `appearanceSuggestion`. Admission keeps only the DIR02 subset and otherwise publishes the passage without it. The consequence publication insert reads the admitted suggestion. Playable continuation does not write the column. This page still authorizes no model call.