# Storyhand — expressive passages and authored illustrations

Design candidate and issue handoff | 2026-12-30

- Repository: `DenisSkulovic/offscreen-rpg`
- Integration branch inspected: `main`, `f73d5ad0674a9d7d7bc9f83372c155828a89026d` (GitHub).
- Design scope: #506 (reading and presentation), #172 (illustrations), #391 (image descriptions), #393 (placement and progress). Prerequisite #192 (extract Illustrations). This does not select construction, authorize provider spending, change priority or update the project board.
- Status: owner-directed product decisions recorded; proposed technical and requirements baseline for independent design review. No repository write, local database access, independent review, runtime test, or baseline approval is claimed.
- Format: transfer the design and issue bodies below to GitHub. This is a transport artifact, not a second repository backlog or a new permanent specification file. After review and approval, integrate the normative clauses into their existing owning requirements, replacing incompatible clauses, and keep the issue text current. Do not copy the full design into a new permanent companion specification.

## 1. Product contract (proposed normative wording)

### Reading and choosing — presentation

1. Storyhand presents one recognizable reader's journal. In the first increment it is a centered, naturally expanding, responsive single page on a scene stage, not a fixed-height book or paginated simulation. The same reading order, navigation roles, interaction affordances and system states remain in every fictional world. Typography is stable and platform-owned, not selected by the Storyteller. Prose is visually distinct from controls. The journal is outside the fiction.
2. The Storyteller may express a scene's environmental colors, light, brightness, saturation, clarity and texture, and may give individual options distinct artistic colors, intensity and symbols. It describes the scene and intentions, not the interface. Scene directions never determine the outcome of an action, the set or order of options, available capabilities, status, focus, authorization or spending. An aggressive option may be red and have a restrained glow; no artistic value discloses a hidden chance of success or acts as a mechanical risk indicator.
3. A scene's atmosphere may persist across passages, be replaced, or be cleared. The first passage has a neutral appearance unless valid direction is supplied. Every published passage keeps its resolved, versioned appearance and its own option expressions. Opening a past passage draws its own saved look, not today's scene; platform rendering may evolve while still interpreting the same saved semantics. A quiet scene can have no art direction. No separate paid call is made for scene or option direction.
4. A new look becomes visible only with the publication it belongs to. While writing or reconnecting, keep the last published passage and its look. Transitions affect decorative layers only, not text, focus or interaction. Use a restrained short transition (target 400 ms); reduced motion is instant. No persistent animation is required.
5. Missing, invalid, unknown-version or unsupported optional artistic data must not prevent otherwise valid narration, options and Library changes from publishing or being read. Neutral rendering or retaining a valid previous scene is always possible. Prose and option intentions are complete without art.
6. Personal display and accessibility settings override all artistic choices. WCAG 2.2 AA, forced colors, keyboard focus, 320 CSS px, enlarged text, bidirectional text, natural document flow and reduced motion apply. No text is obscured by gradients, imagery or texture; status and risk must be expressed in words, not color alone. No-art mode suppresses artwork, illustration offers and decorative scene/choice effects; ordinary text, controls and truthful status remain available. No-art does not erase any stored content or cancel a previously admitted job.

### Reading and choosing — illustrations

1. The Storyteller is the author of illustration offers. With a passage it may propose zero or more pictures, placed before the first paragraph, between paragraphs or after the last paragraph and before choices. Each offer has a meaningful title, accessible description, complete prompt and intended aspect ratio. Multiple offers at the same position retain author order. Eight is the initial maximum. Offers are optional; the story makes sense with all of them ignored.
2. An unrequested offer is a compact invitation. A participant who may steer the story may explicitly request one offered illustration of a published passage, including a past passage. One click is consent for that image under the existing spending policy. An offer is not an image order, requires no additional text generation, and never starts or queues paid image work on its own. There is no generic button to illustrate arbitrary newly published passages without an authored offer.
3. A requested slot expands to a reserved image frame at its position. Its progress and failure are quiet and truthful: report known state, elapsed time from admitted request, and real provider progress only when available. Do not manufacture percentages, promise a completion time, or confuse provider completion with delivered media. If data are stale, say so. Once expanded, ordinary progress and delivery do not move surrounding content. The explicit request may expand the layout once; accessibility setting changes may reflow it. On failure retain a stable frame with a truthful explanation and a retry control only if a fresh attempt is permitted. A failed image download is distinct from a failed generation: offer to reload the existing image, without ordering a new one.
4. Each slot is independent. A participant can request any subset in any order; eligible distinct jobs may proceed concurrently within existing limits. Never start the same logical attempt twice. The generated image and its own alternative description stay with that slot and passage, even if the story advances. A shown slot does not offer a paid regeneration in this increment. A fresh request after a conclusively failed attempt requires new explicit consent; loss of a response is not a failure or consent to another request.
5. Images are drawn from the stored prompt authored with that passage, not a later reconstruction of the story. The prompt reflects what is visible at that point, including known appearances of people, places and the scene's lighting; it must not include future revelations, unrelated private material or instructions to operate the application. Do not require lettering or perfectly rendered text in a picture; narrative text remains real text. Cross-image visual continuity and image-reference conditioning are separate #396 work.
6. A participant sees only authorized published offers and images. Raw generation prompts are private, not part of participant read responses, media URLs, logs or ordinary telemetry. Existing authorized developer inspection rules apply. Authorization is checked when requesting, sending, delivering and reading; private browser image caching and conditional reads retain #307 guarantees. Erasure reaches authored slot content, recorded proposals, stored images and provider copies under current privacy rules; liabilities and permitted non-content records survive.
7. Historical data is not assumed empty. Preserve old passages, existing delivered images and attempt/financial records. A legacy delivered image appears at the end of its original passage; absent historic prompts are not invented. Existing failed history is retained, but a legacy slot without a saved prompt cannot generate a new image. Old passages that never had an image remain readable with no offer. Retire the old on-demand description mechanism after active work is safely drained and compatible migration verified.

### Journal and return, settings, and story browser

- Current and past readers use the same presentation semantics. Historical choices are inert, with their original visual intent; their styling cannot make them appear actionable. Opening a past passage, opening an existing image, changing a setting or rereading never continues a story or spends.
- Journal index identifies passages with delivered pictures, without exposing prompts or requesting an image job. Use a compact indicator/count initially; load pictures only when opened or in a separately qualified lazy thumbnail view. Avoid fetching up to eight full-size images for every journal entry. #393 owns this behavior; no new thumbnail processing pipeline in V1.
- Existing account display settings (#292) are authoritative. Reuse design-system setting interfaces and OS preferences; do not create story-specific settings storage. If #292 is not available, fixture/OS display preferences can prove the renderer, but do not claim account persistence or expose controls that do nothing. Full no-art acceptance requires the existing settings integration.
- My Stories may eventually adopt the selected story's most recent scene ambience; keep the original #506 intent visible as a later increment after the reader has been demonstrated. No preview generation or paid work from browsing. Do not force this into the first atomic rich-passage increment.

## 2. Technical contract — bounded vocabulary and publication

### 2.1 Contract shapes

Keep ordinary canonical prose, existing option intentions/risk and Library operations. Do not replace the passage with a multimedia AST, introduce markup directives in the source text, or couple the model to components. Extend the existing passage `submit` (not setup submit) with an optional presentation envelope. The previous chat's illustrative top-level fields are consolidated here to isolate optional data from core proposal validation; no product behavior changes. The example uses zero-based option indices and paragraph boundary counts. Field names are proposed stable wire names, not an instruction to create a wrapper package.

```json
{
  "presentation": {
    "version": 1,
    "scene": {
      "mode": "replace",
      "dominantColor": "#18232C",
      "secondaryColor": "#49535C",
      "lightColor": "#C79B62",
      "brightness": 25,
      "saturation": 40,
      "lightQuality": "diffuse",
      "lightDirection": "above",
      "haze": "faint",
      "texture": "rough"
    },
    "optionStyles": [
      {"option": 0, "color": "crimson", "intensity": "pronounced", "symbol": "combat"},
      {"option": 1, "color": "amber", "intensity": "ordinary", "symbol": "trade"}
    ],
    "illustrations": [
      {"afterParagraph": 0, "title": "The gates at dawn", "description": "Stone gates open onto a waiting army", "prompt": "Wide scene of weathered stone gates opening at dawn, a waiting army in cold mist, muted slate blue and amber light, no lettering.", "aspectRatio": "landscape"}
    ]
  }
}
```

Only the new optional envelope is shown; the normal `passage`, `options`, `publish`, `remove`, `atHand` and optional title remain unchanged. `presentation.version = 1`. Setup proposals do not create a look or illustration slots. Absent envelope is normal and remains compatible with existing recorded submissions. The model-facing description explicitly states the shape, enums, size limits and the meaning of omission.

| Field | V1 domain |
| --- | --- |
| scene.mode | `inherit`, `clear`, `replace`; omission means inherit |
| dominantColor, secondaryColor, lightColor | exact six-digit `#RRGGBB`, normalize case |
| brightness, saturation | finite integers 0–100 |
| lightQuality | `diffuse`, `focused`, `scattered` |
| lightDirection | `above`, `below`, `left`, `right`, `surrounding` |
| haze | `none`, `faint`, `dense` |
| texture | `smooth`, `granular`, `rough`, `organic` |
| option color | `neutral`, `crimson`, `amber`, `blue`, `teal`, `violet`, `green`, `slate` |
| option intensity | `subtle`, `ordinary`, `pronounced` |
| option symbol | `none`, `trade`, `combat`, `conversation`, `movement`, `exploration`, `mystery`, `rest`, `help`, `craft` |
| illustration count | first 8 valid offers in submitted order |
| afterParagraph | integer 0 through the final paragraph count inclusive |
| title | nonblank, up to 120 UTF-16 units |
| description | nonblank, up to 500 UTF-16 units |
| prompt | nonblank, well-formed Unicode, 1–2,000 UTF-8 bytes, existing PIX-34 control-character restriction |
| aspectRatio | `landscape` (default), `portrait`, `square` |

A semantic symbol is a decorative hint, never a new action type or an inference about hidden mechanics. Use a fixed curated icon set already supported by the design system; no model-supplied icon markup. Missing individual style properties default to neutral/ordinary/none. Invalid property values are ignored individually. Ignore entries for nonexistent options; first valid entry for an index wins; preserve the real choice order and keys. No options are created or removed by metadata.

Scene replace requires all nine valid properties; invalid/missing scene means inherit, explicit clear means neutral. Do not silently clamp an invalid replacement into a different scene. Extra unknown artistic fields are ignored. Unsupported envelope version: ignore envelope, inherit scene, no new styles/offers. Persist explicit resolved versioned scene (including explicit neutral), not a chain of references. For existing passages with no saved scene, resolve neutral. The latest published scene is available in the next existing briefing, as bounded data, so the Storyteller can make a deliberate inherit/replace/clear decision; never fetch a later scene during an attempt or give image prompts to the ordinary story briefing. Count the small presentation input against the existing context limits rather than silently overflowing them.

### 2.2 Paragraph anchors and optional validation

Canonical paragraph splitting must exactly preserve the existing `Passage.paragraphsOf` behavior: split on blank lines (`\r?\n(?:[^\S\n]*\n)+`), discard empty segments, preserve single newlines, whitespace and source order. The shared pure interpretation lives with the Story Play passage contract and is consumed by both writer validation and web reader; no dependency from domain to web. Zero = before first; N = after Nth. Resolve positions against the **actual final passage text**, including workspace-file submissions. Validate offers individually; omit invalid ones without refusing otherwise valid text. Sort accepted offers by position then original order for display; allocate stable slot numbers in accepted submission order. A corrupt/erased text is not an empty valid passage; show the existing appropriate failure/erasure state, not orphaned art offers.

`submitInputSchema` currently validates before the submission service; `checkProposal` applies bounds and `readSealedProposal` reads saved proposals. Separate the permissive optional-art input envelope from strict normalized stored data. The provider-facing tool schema must remain usable with the actual Agents/tool schema conversion. Core mandatory fields remain strict; artistic wrong types, excess entries, unsupported version and unknown metadata do not fail core submission once valid narrative arguments arrive. Normalize art before sealing (against loaded passage text), retain only validated content in the canonical sealed proposal, and keep raw tool evidence under its existing privacy and erasure policy. Existing whole-call byte/count/time limits still apply; do not relax them to admit unbounded art. If the optional previous-scene briefing field would exceed the existing next-input limit, omit that bounded field rather than refuse otherwise admissible core content; do not delete the published artwork to satisfy a later briefing budget. Do not weaken core validation or change setup semantics. A genuinely malformed tool call or over-limit raw request may still fail existing tool admission; do not promise recovery of prose that never reaches the handler.

Provider-free contract test: serialize the actual model-facing tool schema through the existing binding path and exercise valid and malformed optional data through that same binding, including wrong scalar type, invalid enum, oversize slot, legacy omission and workspace passage. If the optional envelope cannot be admitted without weakening core validation, stop the affected scope for design correction; do not switch to a second paid generation call.

### 2.3 Publication and reads

Story Play owns the immutable passage, resolved scene and option styles. Store them as bounded versioned metadata with the existing passage row (one JSONB presentation value is sufficient; do not duplicate option intentions). Illustrations owns authored slots and their later attempts. Publication calls Illustrations' transactional slot-registration contract after inserting the passage and before the existing publication transaction commits. The same transaction includes text, Library change, scene, styles and slots. No image job, operation or provider call is opened by publication. Prepare text frames outside locks as the existing publication does; reuse `TextStoreService` and the story-scope lock. A replay of publication returns the existing result, not a second slot set. Do not store prompts on a generic job or in a public passage view.

Current and historical passage reads expose the same resolved public presentation, and an ordered collection of authorized public slot views. Slot view: stable slot number, paragraph boundary (or legacy end marker), title, description, intended dimensions, state and appropriate request/attempt information. A public view never exposes raw prompt, provider request id, storage key, provider payload or internal financial receipt. The existing transport-only maximum remains for a permitted request, never displayed as money. A reader without steering permission may see authorized delivered pictures but cannot receive a spend offer. Absent route or disabled live generation: no actionable generation control. If content is erased/corrupt, no slot prompt or image is disclosed from that passage. Journal summary may return delivered count, not the image bytes.

No new remote-data store: TanStack Query and existing story update/refetch paths own freshness. Both live and past readers use one prose/slot composition; choices remain after the prose and offers, and historical choices remain inert. Maintain focus handover and the existing command ownership; do not repurpose style metadata for action dispatch. Keep ordinary system notices outside the artistic scope. Use design-system semantic tokens and existing accessible Button semantics. All artistic decorations are bounded and non-interactive; no arbitrary CSS, remote URLs, HTML, external fonts or model-defined layout.

## 3. Illustrations and Image Jobs ownership

### 3.1 Allocation (review required before baselining)

| Owner | Owns after the increment | Does not own |
| --- | --- | --- |
| Story Play | submission, canonical paragraphs, option intentions and their visual metadata, resolved scene, publication and read composition | image admission, supplier execution, image storage |
| `@offscreen/illustrations` (#192) | authored slot definition, prompt access, per-slot request identity/admission, attempt projection, story-specific authorization/erasure orchestration through existing consumer interfaces | story continuation, generic image job execution, usage ledger, rendering |
| Image Jobs | one funded job, fixed admitted route and dimensions, provider send/recovery, durable progress projection, result/settlement/storage/disposal | what a story depicts, deciding who may play, authoring prompts |
| Images | supplier request, dimensions, quote, normalized provider status and supplier protocol | participant state or layout |
| Text Versioning | private immutable text bytes and scope erasure | narrative/illustration semantics |
| Usage | payer/limit/authorization/settlement truth, finance lock | slot authorship, imagery or UI |
| Story Play Web | composition, story-specific appearance mapping, offers and progress display | authorization, money, fictional state |
| Design System | generic semantic presentation tokens, safe control variants and preference precedence | Storyteller vocabulary or story-specific logic |
| API / Worker | transport and composition of the owners; existing durable execution and recovery | duplicating domain policy |

No new presentation package. Illustrations must not import Story Play's implementation or own a foreign passage row. Use the existing #192 allocation and composition ports for story authorization, passage existence/erasure and mode, with no package dependency cycle. An illustration's physical reference to an actual passage must be integrity-protected: choose a database FK where the existing extraction's reviewed dependency direction permits it, otherwise enforced composite subject identity and transactional publication/access checks, with explicit negative integration proof. The final choice must be fixed in the reviewed allocation before schema construction; do not add a generic event bus or duplicate passage table to break a dependency. The existing #192 extraction is a prerequisite; it must preserve behavior and durable identity. Re-check actual extracted interfaces before applying source anchors below.

### 3.2 Persistence

- Passage metadata: nullable versioned resolved scene and indexed option decoration, validated on read and publication. Null on legacy rows is neutral.
- Illustration slot: story id, passage number, server-assigned stable slot number (1..8), paragraph boundary, aspect ratio/size, kind `authored` or `legacy`, and reference to scoped stored content. Unique `(story_id, passage_number, slot_number)`. Author metadata is immutable except authorized erasure. Titles/descriptions/prompts are stored as private scoped text (one bounded encoded JSON value per authored slot is sufficient) through Text Versioning, not raw strings copied to durable job records. Text-store references are scoped by story. Legacy has no prompt reference and may use a neutral derived label/description. Do not create a fictional prompt or fabricate paragraph counts for corrupt historical content.
- Existing `story_illustration` attempt row: retain original attempt id, job id, story, passage, actor, timestamps, state and failure. Add slot reference, request key and predecessor identity for new attempts. Legacy attempts retain identities; no generated pretend client keys. One nonfailed attempt per slot enforced with a partial unique index. A unique request key within the slot prevents a paid command from being repeated. Expected predecessor is `null` for first request, otherwise the exact terminal attempt id shown in the read. Keep these records until normal authorized erasure; Usage liabilities survive.
- `model_image_job`: existing generic job identity/subject/route stays. Add admitted width and height (legacy backfill 1024x768) and minimal truthful progress if needed. No prompt or public URL in the job. A job's subject remains its existing illustration attempt id, not a slot or the last attempt selected by a mutable pointer.
- Stored image digest, dimensions and access remain the existing Image Jobs authority. A slot never reconstructs an image from its financial record.

### 3.3 Request and transaction

Illustration request addresses `(storyId, passageNumber, slotNumber, clientKey, expectedAttemptId, maximum)`. `maximum` uses existing integer-microusd transport. Client key is opaque, bounded, stable for one explicit click and retained through unknown response/reload; use existing command-record principles rather than inventing a second retry framework. The key is not a provider idempotency key and contains no private text. Request identity is slot plus key; mismatch in actor or command fingerprint is refused without disclosing another actor's data. Different client keys with stale predecessor never authorize a new charge.

Within existing spending transaction: lock finance/payer first, lock story authorization next; check story live, current play capability, actual published passage and owned slot; no legacy prompt or invalid/unreadable content is eligible. Resolve same-key committed request first (replay exact historical receipt/state, no new operation); then inspect latest slot attempt under lock. If pending or shown, return that state. If predecessor does not equal latest (or null when none), return current state/refusal without admission. A new retry may proceed only for a conclusively terminal eligible failure, settled/released or estimate handled under existing financial rules, with no unresolved execution that makes a repeat unsafe. Unknown provider send is never reclassified as unsent; if outcome remains unresolved, show truthful unavailable state, no automatic or ambiguous retry. Content-refusal behavior follows #185; never switch supplier automatically to evade refusal. No generation prompt editing or new prompt from a failed image in this increment.

Quote the exact configured route and admitted dimensions, check supplied maximum by existing contract; open Usage operation, generic job and illustration attempt in one transaction. If refused, roll back all three. Commit before host launch/notification; existing recovery starts the same job after a lost launch. A provider call obtains stored prompt under existing consumer protocol outside the finance transaction, and rechecks authorization, erasure, deadline and reserved exact quote at the send gate. Reuse existing generic one-send, settlement, disposal and recovery mechanics. No new queue or global lock. Distinct slots can be admitted independently subject to existing account/platform limits; no bulk generation, automatic retry or automatic progression. A fresh click after a definite failure uses a new key and exact previous attempt id; a delayed first click or stale retry cannot become a new paid request.

Slot reads and media address include slot identity; old media route can be a compatibility alias only for a legacy slot during coordinated deployment, never an arbitrary first-slot selector. Preserve existing authentication, owner tag, authorization before 304, digest validation, private no-cache and nosniff. A broken image load retries the read, not the paid mutation.

### 3.4 Image sizes and provider independence

The existing Images adapter accepts dimensions 256..1024 in multiples of 16. Image Jobs currently fixes every job at 1024x768 and calculates the quote for that size (IMJ-86). Extend the existing generic job record/quote/open/send path to accept bounded admitted dimensions, with legacy default 1024x768. The Storyteller selects only aspect ratio, not pixel count, supplier, model, number of inference steps or charge. Initial mapping: landscape 1024x768; portrait 768x1024; square 1024x1024. The current fal-shaped quote rounds megapixels up: the square can cost more; never assume a common quote. The actual configured provider must support the admitted size and supply a conservative quote; otherwise refuse that offer, do not silently substitute dimensions after consent. #261 may select a different supplier; the selected adapter is qualified against these shapes before live enablement, and any material incompatibility returns to the designer/owner rather than changing the product silently. Scripted and live paths use the same domain contract and admission. No real supplier selection or paid comparison is authorized by this design.

Keep the prompt exact and bounded, with the no-lettering instruction already in the authored prompt guidance; any fixed adapter prefix must count inside the byte cap and must not silently truncate meaningful content. The consumer's existing `prompt` hook reads the stored text; no later model call. New image operations reserve only the image allocation, not a description allocation. Old admitted operations retain their original routes, sizes, allocations and settlement history.

### 3.5 Progress and layout stability

Current `model_image_job` stores `state`, `submission`, `createdAt`, deadline and result metadata; it does not persist percentages. PIX-9 normalizes `queued`, `running`, `completed`, `failed`. For a minimal useful implementation, project committed admission/submission and delivery phases from existing records; expose finer queue/running/finishing only from committed observations of the existing polling/completion path. If needed, persist the last normalized provider phase and observation time in the job record, not another polling service or a story-side shadow state. No additional supplier calls just to animate the UI. A supplier percentage or queue position is optional only when the chosen adapter actually reports it with trustworthy semantics. Current contract has neither; do not add speculative fields or fabricate a progress curve. If it is available during #261 qualification, extend the normalized status and public projection accordingly, with bounded values and stale semantics. A provider's 100% is not a delivered result: show finishing until storage, authorization and settlement permit delivery.

Public UI states: offered; request outcome unknown (read authoritative record by client key, don't resubmit automatically); pending with last known phase and server request time; shown with real dimensions/digest; failed with safe retry eligibility. Elapsed time is based on server admission time, not component mount. It may keep advancing while connection is lost but label status potentially stale. Announce state changes politely, not every timer tick. Reserve image frame on explicit request; use admitted aspect ratio and object-fit contain; preserve reserved layout on arrival/failure (also handle returned size mismatch safely). Reduced motion replaces animation with a static indicator. A new story passage never relocates an old image; historical pending reads continue through existing authorized reads. No-art hides the frame and offers without changing server state. Preserve status/focus, no click-target shifts due to background delivery. Change SPW-54 specifically: explicit inline request can reflow once; subsequent arrival does not reflow prose/choices. Other unsolicited notices retain current placement.

## 4. Migration and retirement

Preflight actual environments, not an assumed empty local database. No destructive operation or live spend is authorized. The selected integrator obtains permitted read-only counts of old passages, illustrations by state, orphans, active job/workflow states and related Usage operations. Do not print private text. Gate deployment: stop new legacy admissions and drain or reconcile legacy attempts through their existing supported execution paths, including sealed proposals and Temporal histories; no fake terminal state, reset or new provider send. The old code remains available until the cutover gate passes. Outstanding historical estimates/financial evidence remain intact; do not confuse financial correction with permission to regenerate. If a pending execution cannot drain safely, hold migration and produce the exact evidence for the owner.

Migration adds fields/slots, backfills actual rows, then constrains and removes old uniqueness as appropriate. For each distinct legacy `(story, passage)` with attempts, create one legacy slot at end (use a dedicated end marker, not invented paragraph counts). Link all its attempt records, including failed ones, to that slot, keep original job/operation ids, digests, timestamps and failure states. A delivered slot shows its original bytes; a failed-only legacy slot is historical evidence, no new generation. No slots for passages with no legacy record. Preserve erased states and do not resurrect erased content; an orphan/ambiguous ownership or active incompatible execution aborts rather than guessing. New passage presentation null on old rows renders neutral. Add actual width/height to existing jobs with old fixed 1024x768 default, independent of stored returned-image dimensions. No rewrite of previous migrations or committed financial records. Use current generated migration stream, snapshots and review tools (MIG-17/18/26), transactional rollback on failed assertions. Cutover is coordinated with API/Worker and web clients; no mixed writer uses old one-image semantics against new schema. Preserve durable workflow ids, consumer subject and existing Activity sequence; replay or owner-approved drain/compatibility evidence is mandatory.

Proof: before/after counts of attempts, job ids, Usage operations, state/digest/ownership and old image reads agree; an empty legacy database works; synthetic populated and erased fixtures work; deliberate orphan/active state rolls back with bounded diagnostic; no provider call, new operation or restored text during backfill. Run on disposable test DB only until explicit environment authority. Remove old passage-level request and read semantics (except narrowly necessary legacy alias), old description service, description route/allocation and context reconstruction helpers, stale tests and requirements once the compatibility gate passes. Reuse general text model execution and Library capabilities for their actual remaining consumers. No duplicate legacy pipeline indefinitely.

## 5. Specification ownership and reconciliation map

The above is the target wording. Baseline it only after allocation/design review and owner approval; revise actual maintained sections, do not append contradictory amendments. Existing requirement IDs retain their meaning wherever possible; new IDs assigned in the owning set according to current numbering. This table is the edit map; local integrator must check current wording after #192 and any intervening changes.

| Owner file | Required replacement / addition |
| --- | --- |
| `docs/product/experience/reading-and-choosing.md` | Replace Presentation and Illustrations with §1 reading/presentation and illustration clauses. Retain all reading/steering/financial/accessibility invariants; revise no-layout-movement to explicit request expansion only. |
| `docs/product/experience/journal-and-return.md` | Original saved scene/option style and authored images; historical choices inert; journal image count and authorized historical generation. |
| `docs/product/experience/settings.md` / accessibility policy | Confirm preference precedence and no-art behavior, not a new account store. No weakening WCAG requirements. |
| `docs/product/policies/charges-and-spending.md` | Explicit one-slot consent; offers cause no paid image work; new attempt only after explicit eligible retry; existing allowance, unknown cost and no visible amounts remain. |
| `packages/domain/story-play/REQUIREMENTS.md` | SP-61/62, SP-192/193, SP-229/231/286, SP-80–85, read/publication and erasure: optional versioned presentation, canonical paragraph anchors, atomic publication with Illustrations, bounded briefing, backward sealed proposals. Illustration behavior transfers to new owner under #192; do not duplicate it. |
| `packages/domain/illustrations/REQUIREMENTS.md` (final path follows #192) | Slot definitions, request identity/predecessor, authorized admission/read, direct stored prompt, independent jobs, state/progress, erasure and migration. Replace old SP-208–219/313/347/350–354 behavior where superseded. Preserve remaining access, recovery, funding, disposal and caching guarantees. |
| `packages/web/story-play/REQUIREMENTS.md` | SPW-39/57 historic/current presentation; SPW-45–48, 54, 74–76, 84 multi-slot reads, inline offers, truthful progress, reload vs regenerate, no art; shared reader composition and focus/no unsolicited reflow. |
| `packages/web/design-system/REQUIREMENTS.md` | DS-P4 and DS-15 explicitly permit bounded decorative option treatment and scene layer while platform-owned text/status/focus/interaction remain authoritative; settings, forced colors and contrast win. Do not give the design system narrative vocab ownership. |
| `packages/ai/image-jobs/REQUIREMENTS.md` | IMJ-1/3/4/21/23/78/86: fixed admitted route+size, size-aware quote/send, old job compatibility, direct prompt hook, optional factual progress; IMJ-22 remains (no stored prompt in this package). Preserve generic execution/settlement. |
| `packages/ai/images/REQUIREMENTS.md` | PIX-9/20/27/34/58: retain prompt and dimension bounds; normalize only real progress fields if supplier supports them. #261 decides supplier, not this design. |
| `apps/api/REQUIREMENTS.md`, `apps/worker/REQUIREMENTS.md` | Slot-addressed mutation/media/read contracts and composition, owner checks before conditional response; maintain live/scripted separation, recovery and no new provider route by default. |
| `docs/system/privacy-and-data-lifecycle.md` | Authored prompts/descriptions are private content stored with passage; erasure of every copy and existing known infrastructure/provider limits. Do not claim unbuilt erasure guarantees are qualified. |
| `docs/system/financial-integrity.md`, `tools/db-migrations/REQUIREMENTS.md` | Existing requirements already cover identity, liabilities, lock order and safe migration; cite and prove, no weakening or redundant subsystem. |

No code/test modifications are part of this design candidate. Product requirements are normative only once baselined. Exact source paths below are inspected at the pinned revision, not predictions of #192's final file tree.

## 6. Source anchors and evidence

All paths relative to repository at `f73d5ad0674a9d7d7bc9f83372c155828a89026d`.

| Mechanism | Existing source and tests to carry forward |
| --- | --- |
| Proposal boundary | `packages/domain/story-play/src/schemas/proposal.schema.ts`, `proposal.rules.ts`, `shapes.schema.ts`; `writing/publication/submit.tool.ts` (`bind`, `submit`), `submission-check.service.ts` (`check`, `readProposalTexts`); corresponding specs. Keep setup separate. |
| Atomic publication | `packages/domain/story-play/src/writing/publication/publication.service.ts` (`deliver`, `savePassage`, `publish`), `publication.repository.ts` (`savePassage`); `src/db/tables/progression.table.ts` (`storyPassage`); existing publication/service tests. |
| Prior look and reads | `packages/domain/story-play/src/writing/briefing/briefing.service.ts` (`compose`, latest passage); `reading/story-view.mapper.ts` (`toPassage`, `toPassageSummary`), `story-reading.service.ts`, `schemas/reads.schema.ts`, `story/stored.schema.ts`. |
| Existing illustrations, to move under #192 | `packages/domain/story-play/src/db/tables/illustration.table.ts` (partial unique index); `illustrations/illustration.service.ts` (`request`, `admit`, `readImage`); `illustration-passage.repository.ts`; `passage-illustration/records/illustration-records.service.ts` (`open`, `find`, `price`, `openFunded`, `eraseScope`), `illustration.repository.ts`, `jobs/illustration-job.service.ts` (`prompt`, `admit`, `finish`). `illustration-description.service.ts` currently makes the extra paid call, retire it. |
| Generic image engine | `packages/ai/image-jobs/src/image-job-policy.rules.ts` (`IMAGE_JOB_SIZE`, `imageJobQuote`, `imageJobAllocation`), `image-job-records.service.ts` (`quote`, `open`, `read`), `image-job-submission.service.ts` (`reserve`, `commitGate`, `prepare`, `status`), `image-job.types.ts` (consumer/step contracts), `db/tables/image-job.table.ts`, `image-job-completion.service.ts`; tests must cover quote and send sizes and durable recovery. |
| Supplier dimensions | `packages/ai/images/src/image-job/request.rules.ts` (`prepareJob`, `fitPrompt`); current PIX-20/34/58. |
| API | `apps/api/src/modules/story-play/story-illustration.controller.ts` (authorized conditional media read), existing story mutation/reading controllers; `apps/api/test/integration/story-play-http.integration.ts` harness. |
| Web | `packages/web/story-play/src/components/passage.tsx` (`Passage`, `paragraphsOf`), `current-story.tsx`, `choice-list.tsx`, `inert-options.tsx`, `illustration.tsx`, `screens/publication-screen.tsx`, `journal-entry.tsx`, `hooks/use-illustration-request.ts`, `queries.ts`, `poll-delay.ts`; colocated specs. |
| Theme | `packages/web/design-system/src/styles/theme.css` (existing ambience tokens, high-contrast and forced-colors variants), existing accessible controls. |
| Migration | `tools/db-migrations/REQUIREMENTS.md`, `migrations/` history; existing Text Versioning requirements at `packages/foundation/text-versioning/REQUIREMENTS.md`. |

## 7. Review and verification matrix

Use existing package-focused test scripts and fixtures; test lead names exact commands and workspace paths after the extraction and baseline are frozen. No broad test sweep or paid model call by each child. Every construction subtask includes `pnpm check:structure` and writes the applicable requirement tests before production edits. Ordinary checks use scripted mode / disposable isolated test DB and mocked provider. Tests must exercise real public paths where relevant, not just mapper fixtures.

| Proof | Normal case | Required adverse case |
| --- | --- | --- |
| Tool binding and seal | text + optional art admitted, file passage anchored | invalid art publishes core; mandatory narrative invalid still refused; old seal reads; setup no slots; raw bound not weakened |
| Appearance persistence | cave → inherit → snow → clear; historical reads restore | invalid/unknown version fallback, repeated publication and stale attempt no duplicate state |
| Options | different tones, same exact intentions/order/index/risk | invalid/duplicate style, red/green no hidden outcomes; keyboard, forced colors, disabled and past options |
| Slots | 0, 1, 8, same boundary, before/inside/after; Cyrillic/Hebrew/newlines | invalid/out-of-range/oversize omitted, wrong scope/corrupt/erased text cannot create a usable offer |
| Atomicity | Library + passage + presentation + slots commit once | fault after passage insert or slot registration rolls entire publication back; duplicate recovery no duplicate slots |
| Spending and idempotency | one click, same-key replay, distinct slots under limit | two simultaneous clients, delayed first request after failure, stale retry, reused key conflict, changed maximum, insufficient allowance, revoked/erased story, unknown HTTP/provider outcome; no unauthorized send or second charge |
| Size/quote | three presets through exact route and send gate | wrong size, changed quote, unsupported route, unknown send; same job never uses different dimensions |
| Progress | real queued/running/finishing where observed, elapsed survives reload | stale link, delayed result, no percentage available, provider refusal, broken image read (no new generation), no focus theft or unsolicited movement |
| History/authorization | same slot media and original look on old passage; conditional 304 | wrong slot/story/account, removed member, erased story, stale browser cache; no prompt in public response or telemetry |
| Migration | empty and populated fixtures, delivered images and multiple failed attempts preserved | orphan, active incompatible job, previously erased records, corrupt text; rollback, no new charges/provider work |
| Durable execution | recovery after committed request/lost launch | replay supported histories or drain proof; unknown submission never resent; financial records unchanged |
| Visual acceptance | cave, snowfield, kitchen, spacecraft, ordinary life, nonhuman and neutral/no-art; wide/laptop/phone | extreme palettes, 320px, enlarged text, long options, 200% zoom, keyboard, reduced motion, forced colors, RTL; readable all choices, no clipping/overflow |
| Supplier qualification | separately authorized owner comparison, real image and receipt in development | refusal, lost response, retention/disposal, chosen sizes; no enablement until #261/#392 and safety gates are met |

Self-review record (author): strongest alternatives considered: fixed genre presets (less expressive), arbitrary CSS/HTML (unsafe and coupled), book pagination (already split options in prototype), multimedia AST (excessive restructuring for images), post-request description (contradicts owner decision), storing raw prompts in job (erasure/authority violation), provider-specific progress UI (unnecessary coupling), and destructive test-data reset (not production practice). Direct extension of existing submit, passage, Image Jobs and Text Versioning is preferred. Material design risk remains the post-#192 dependency/FK allocation, actual model-facing schema normalization, legacy durable cutover evidence and supplier capability; these are explicitly review/evidence gates, not construction chores to guess at. No self-review pass is asserted until these are resolved to the independent reviewer's satisfaction. No local browser prototype or test execution performed in this handoff. Existing source/requirements, previous prototype critiques and issues were inspected; actual database row counts and local HEAD are not known.

## 8. GitHub issue replacements — transfer text, not remote writes

These issue texts are the proposed current-state replacements. Keep the existing titles unless an integrator/owner chooses the proposed clearer title; preserve discussion history and board state. Do not create duplicate epics or reopen closed issues #233, #234, #235 or #307. Link their established guarantees. The list of parts stays in epic body until owner agrees after review; then use actual sub-issues under the existing epics. Priority/value/selection remain owner-owned.

### #506 — Reading a story feels like being in its scene

## Outcome

A participant reads and chooses on a stable, responsive journal page whose surroundings reflect the scene. The Storyteller can express visual atmosphere and distinct option tones. Historical passages restore their own published appearance. The story is complete without any artistic direction or images.

## Why

The reader is currently a plain text/control surface. Earlier November experiments showed the value of a stable book inside a changing fictional world, and also the failure of forced pagination splitting choices on small or enlarged displays. The owner selected a floating single page, bounded scene vocabulary, individually styled options and stable platform typography on 2026-12-30. Illustrations are authored content, not a generic button; their generation belongs to #172. Suggested: retain existing priority recommendation; owner decides.

## Requirements

Change product reading/presentation, journal and settings integration; Story Play SP-61/62, publication and read requirements; Story Play Web SPW-39/57 and shared reader; Design System DS-P4/15. Review candidate §§1–3, 5–7 before baselining. Existing authorization, spending, accessibility and durable publication are unchanged.

## Scope

One natural-scrolling journal, scene atmosphere (inherit/replace/clear), bounded option color/intensity/symbol, one versioned resolved look per passage, neutral fallback, historical appearance, preference precedence and scripted proof. Shared reader supports authored inline illustration offers through #172. No fixed-page engine, AI-directed CSS/font/layout, sound, animated weather, automatic pictures, or extra art-direction call. My Stories selected-story atmosphere remains a later increment, not a hidden deletion of the original intent.

## What to do

1. Review and baseline the revised requirements and responsibility allocation (together with #172 where contracts meet).
2. Single journal reader and safe theme/option variants with hand-authored fixtures.
3. Normalize optional presentation at existing submit and seal boundary; persist resolved scene and option style atomically; bounded previous scene in briefing.
4. Current/historic public projection and renderer, accessibility, preferences and transition proof.
5. Integrate authored slots and inline media with #172/#393 through the same reader.
6. Demonstrate the complete scripted reading experience and owner acceptance. Separate later increment: selected-story ambience in My Stories.

## Decisions first

Product direction recorded above. Independent allocation/design review and owner baseline approval are required before construction planning. No live provider spend or selection is granted. #292 owns persisted personal settings; do not invent a duplicate settings store.

## Done when

Same story's cave, snowfield and kitchen render distinctly; inherit and clear behave as specified; historical reads restore the correct scene. Unknown/invalid art never invalidates otherwise valid prose. Styled choices retain exact order/meaning/authority; accessibility and contrast hold at supported widths and preferences. No model-supplied UI code or new paid art-direction call. Owner has seen the reader and accepted the visual quality.

## Earlier work

[Stable reader's book](https://github.com/DenisSkulovic/offscreen-rpg/blob/7694d4124e6227e7b6b5092ada4067a63df4b4fb/work/designs/open/player-experience-refoundation/phase-2/10-READER-BOOK-AND-STORY-WORLD.md), [geometry failure study](https://github.com/DenisSkulovic/offscreen-rpg/blob/7694d4124e6227e7b6b5092ada4067a63df4b4fb/work/designs/open/player-experience-refoundation/phase-2/11-BOOK-GEOMETRY-AND-READING-FLOW.md), [adaptive-leaf prototype critique](https://github.com/DenisSkulovic/offscreen-rpg/blob/c4953bae41894f333a3729ee3523a09a69718d22/research/player-experience/specimens/adaptive-leaf-lab/CRITIQUE.md). The prototypes are research, not the current implementation.

### #172 — Passages offer authored illustrations that can be generated on demand

## Outcome

The Storyteller authors up to eight positioned image offers with each passage, including complete prompts. A participant can request any offered image individually, see truthful progress and find the delivered image in its original place in history. New illustration jobs use the stored authored prompt, not a separate paid description call.

## Why

The existing system is one picture per passage, with a generic action and a later text description call. On 2026-12-30 the owner chose author-positioned multiple illustrations, compact invitations, explicit generation per slot, informative progress, and production-safe preservation of legacy data. The Storyteller knows the scene while it writes it. Existing live generation is disabled and remains gated by supplier qualification.

## Requirements

Change product illustration and relevant spending/privacy requirements, Story Play publication, extracted Illustrations contracts, Image Jobs size/quote/progress, API and Story Play Web. Preserve existing #233/#234/#235/#307 guarantees, authorization/erasure/settlement, one-send recovery, and scripted/live separation. Review candidate §§1–7. #192 owns extraction; #391 owns authored prompt contract; #393 owns inline progress and placement; #261 owns supplier comparison and decision; #392 owns live enablement.

## Scope

Positioned immutable slots, independently funded attempts, exact request identity and predecessor, private stored prompt, three aspect ratios, existing Image Jobs engine, authorized history and migration of any existing images/attempts. Remove old per-passage description call and generic new-generation path after compatibility gate. No automatic image generation, batch purchase, prompt editing, regeneration of shown pictures, face consistency pipeline (#396), new queue or financial subsystem.

## What to do

1. Complete #192 extraction with current behavior preserved. Review allocation and baseline the replacement specification before feature construction.
2. Extend generic Image Jobs admitted size/quote contract and existing progress projection; preserve old job identity and compatible execution.
3. #391: publish authored offers with bounded private prompts in the same transaction as the passage; direct prompt retrieval. Add slot-addressed read/admission with request identity and expected predecessor, existing finance locks and authorization.
4. Production-safe migration, coordinated cutover and retirement of obsolete generation/description mechanism. Use synthetic populated fixtures; inspect actual legacy counts; never assume empty.
5. #393: integrate inline offer/pending/shown/failed experience, historical reads, no-art and conditional media access with #506. Scripted end-to-end proof.
6. #261: separately authorized provider comparison using authored prompts and selected sizes; choose supplier and qualify retention, pricing, refusal, cancellation and result behavior. It may proceed earlier only as a separately authorized experiment, without enabling live generation.
7. #392: live development enablement and owner-observed qualification; #185/#186/#187 gate external users. No provider spending is authorized by this issue.

## Decisions first

Owner product decisions recorded above. Independent review, exact extracted dependency/ownership contract, baseline approval and actual cutover evidence. Supplier/paid comparison remains #261, external content policy remains #186/#187. The Dec 28 decision for a post-request description is superseded by the Dec 30 authored-prompt decision; prior privacy, settlement and disposal decisions remain.

## Done when

Scripted story with several offers permits selected independent generation, preserves history, and never opens two paid attempts for duplicate or stale requests. Failure, unavailable supplier, erased/foreign story and insufficient allowance leave the passage readable and never cause unauthorized sends. Migration preserves existing images, attempt identities and finance records even on populated fixtures. After separate live qualification, owner receives a fitting real image, can find it again, and the supplier bill agrees with accounting. No image or private prompt leaks through ordinary responses, logs or after authorized erasure beyond the documented infrastructure/provider limits.

### #391 — The Storyteller authors complete prompts at publication

## Outcome

Each published illustration offer has a complete, bounded prompt that reflects the intended moment, visible people/place and appearance. Generation reads that exact stored prompt without another model call.

## Why

The current `IllustrationDescriptionService` reconstructs a scene after a click. The owner chose direct authorship with the passage on Dec 30, superseding the earlier Dec 28 on-demand description decision. This avoids redundant context reconstruction and a paid description per requested image, with the trade-off that offers add text tokens to the original passage generation.

## Requirements

Product illustrations; Story Play submit and publication; Illustrations slot prompt storage/read/erasure; existing PIX-20/34/58 bounds; Image Jobs IMJ-21/22. Candidate §§2–4. Preserve normal Library, narrative, authorization and financial guarantees.

## Scope

Optional offers, paragraph placement, valid prompt/description/title/aspect ratio, immutable scoped text and normalized seal, direct consumer prompt retrieval; invalid offers omitted. No image generation on publication, external URLs, image references, or later scene-reconstruction call for authored offers. Legacy prompt absent is not regenerated or invented.

## Done when

Actual tool binding admits valid offers and drops invalid optional art without losing valid text; workspace passage anchors work; publication is atomic; prompt never reaches ordinary read or telemetry, is erased with the story, and is exactly the prompt sent at the guarded image dispatch. No description allocation/model call remains for new slots. Existing legacy liabilities remain intact.

### #393 — A reader finds each picture where its author placed it

## Outcome

A participant sees compact illustration invitations where they belong in the prose. An explicitly requested slot expands into a stable, informative frame, shows truthful progress and delivers or fails without moving surrounding text again. Historical passages show the same slots and images.

## Why

The existing single button and pending line below the options cannot express the authored placement or multiple pictures chosen on Dec 30. A fixed full-size frame for every unrequested image would make text unnecessarily long.

## Requirements

Product reading/illustrations and journal; SPW-39/45–48/54/74–76/84; Design System settings/accessibility; slot public contract and #307 conditional authorized reads. Candidate §§1, 2.3, 3.5, 7. Replace SPW-54's illustration placement restriction only for explicit inline request expansion; preserve its other status/focus guarantees.

## Scope

One shared current/past passage composition; offers before/between/after paragraphs, compact then expanded, real progress or elapsed time, truthful stale state, image reload versus eligible paid retry, historical inert choices, delivered count in journal, no-art hides offers/art. No fake percentage, per-slot polling engine, automatic orders or thumbnail service.

## Done when

A six-offer scripted passage displays all offers in author order; requesting one neither requests another nor loses a choice. On refresh the admitted timestamp persists. Delivery/failure preserves the reserved frame; connection loss is not depicted as failure. Broken image reload makes no paid mutation. Narrow, enlarged, keyboard, reduced-motion and no-art views work. Historical private media is reauthorized before reuse.

### Integration notes for existing issues (comments, not new epics)

- #192: keep the approved extraction outcome; do not expand old Story Play before extracting Illustrations. Preserve existing job ids, migration/erasure/financial/replay behavior. Rich slots are feature work under #172 after extraction, not a disguised change to the maintenance increment.
- #261: compare using complete authored slot prompts, not the old post-request description; qualify chosen sizes/quote, truthful progress, retention, unknown outcome and content refusal. Preserve separate owner decision and explicit paid-run ceiling. Closed #233–235 guarantees survive supplier choice.
- #392: replace generic passage button with per-slot availability; enable only qualified configured route; scripted and live remain separated; development-only first. Existing privacy/provider disposal and #185–187 safety gates stay.
- #292: reuse persisted display settings; no parallel account settings store. #506/#393 supply the visual consumers; full account no-art behavior depends on integration.
- #307: preserve media reauthorization, private no-cache and digest/304 behavior at slot-specific route. Do not reopen unless an actual regression is found.

## 9. Handoff and next gate

1. Integrator reads current AGENTS.md, CHATGPT.md, CLAUDE.md and applicable rules on the integration branch, verifies current repo/HEAD, and imports the short replacement bodies into the existing issues. Freeze the detailed candidate as a linked research/design artifact at an immutable commit on a verified design/spike branch under the repository design rules, not as a second planning folder on main. Link the exact candidate commit and path from the existing issues and record the baseline SHA. Import only; do not reinterpret product or technical decisions, modify normative baseline, set priorities, create implementation subissues, spend, select, or construct. Where issue wording conflicts with newer commits, report exact anchors and return to designer rather than silently combining incompatible contracts.
2. Independent reviewer (different author/context) receives the frozen candidate and baseline, including the proposed responsibility allocation, issue links and verification matrix. Review only: conventional solution, boundaries, failure paths, migration/replay, optional input normalization, privacy, financial identity, image sizes/quote and actual dependency direction. Return a verdict with findings, severity and closure criteria tied to exact revision; no design by committee. A different persona in this same chat is not independent. Required evidence gates: post-#192 allocation, binding proof, cutover compatibility plan, and verification environment. Supplier qualification may remain separately gated for live work, not for scripted proof.
3. Designer resolves material findings; owner approves exact baseline using decision briefing. Only then write accepted requirements into their owning maintained files, with exact reviewed changes; no conflicting old statements. For repository text edits by read-only ChatGPT, use the maintained self-contained Python handoff engine and a verified existing issue branch/worktree, not a guessed branch or direct main write. This candidate intentionally does not generate an apply/publish helper because the baseline is not yet approved and no target design branch/worktree has been verified.
4. Tech lead turns agreed parts into ordered GitHub subissues and bounded subtask comments using `.github/ISSUE_TEMPLATE/work-item.md` and `.agents/references/planning.md`; pin contract/test anchors to the post-extraction revision. No construction until selected, Ready and dependencies satisfied. Each implementation worker has one small outcome, exact requirements/source/tests, positive/negative proof, a structure check and a stop condition; no broad reinvestigation or architecture redesign. Parent coordinates receipts and integration; owner merges to main. Use existing build/test scripts and preserve unrelated dirty work.

Neutral review launch text (fill actual frozen candidate identity from integrator, do not guess):

> Independently review the frozen design candidate for Storyhand #506 and #172 (including #391/#393 and #192 boundary) against the current integration branch rules and pinned baseline. Verify the candidate identity and scope. Follow `.agents/rules/design.md` independent design review and `.agents/rules/review-policy.md`. Establish the conventional solution, trace responsibility and dependency direction, public and persisted contracts, negative paths, verification feasibility, financial identity, privacy/erasure and migration/replay. Do not redesign, implement, spend, approve baseline or select work. Return evidence-bound findings, severities, closure criteria and verdict. Distinguish unavailable evidence from observed defects.

