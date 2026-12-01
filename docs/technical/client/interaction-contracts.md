# Client interaction contracts

**Owns:** how a player intention, a wait and a draft edit behave on the wire and in client state. **Product honesty** of what the player should understand is [play and decisions](../../product/experience/play-and-decisions.md) and [entry](../../product/experience/entry-and-onboarding.md). This page owns the client mechanism.

**Status (authority):** selected with the [React/Next architecture](architecture.md). Source-observed realization facts are labeled as such under their heading and never promote the target to demonstrated human UX.

**Reader route.** Use this page by question, not as a single narrative. Offered choices and one captured resolution identity → [Intention](#intention). Draft edits, Start anchoring and creation forms → [Drafts and forms](#drafts-and-forms). What the source currently does for story launch → [Current launch realization (dated, source-observed; no human-UX proof)](#current-launch-realization-dated-source-observed-no-human-ux-proof). What the client may claim while work is in flight → [Wait honesty](#wait-honesty). Frozen command and retired-offer boundaries with hydration and hints live in [Commands and hints](state-and-server-boundary.md#commands-and-hints).

**Selected interaction contract**

- Creation is prepared **Play / optional Customize** or one Story Prompt. The client may display queued, running and uncertain launch state, but does not require a generated preview or a Start ceremony. No mandatory preview.
- History controls operate on immutable published scene identities. Forking names the selected scene and never pretends that reading history itself mutates the live branch.
- Free-text gameplay actions are not a selected interaction.

## Intention

The player selects an **offered** intention only. There is no selected route for arbitrary free-form gameplay text.

On the first commit to act, the client **captures** one frozen resolution envelope: the operation identity and the exact payload for that offered choice. That envelope is the only payload that may be sent for that captured choice. The client submits it once. While the result is being prepared, the choice is not left looking freely clickable in a way that would invite a second distinct action.

Repeated clicks resend the same operation identity and payload. They do not roll again, do not create a second effect, and do not treat a lost response as an optimistic committed result. Where the server has already admitted the operation, recovery is receipt- and snapshot-driven, not a second distinct action. A stale snapshot does not restore a retired choice. That boundary is [Commands and hints](state-and-server-boundary.md#commands-and-hints).

Immediate consequences and started intervals remain different server results. An interval shows the saved server deadline. Reload does not restart it. Pause and Resume, when the interval is controllable, are explicit commands against that saved wait, not local timers pretending to be authority.

Generation is an explicit new request or a repeat of an already admitted attempt. An existing `202` and an uncertain provider charge do not dispatch a second model call by themselves.

At the play surface, source-observed resolution command wiring (`play-command-intent.ts`, `use-resolution-command.ts`) implements the freeze, single-operation submit, same-payload retry for `awaiting_ack` and `blocked` only, and receipt-led recovery. `resolution-recovery.tsx` exposes refresh and, when the snapshot allows, retry of **that** story resolution intention with a stable retry id—refresh and retry are not a new player intention surface. A stale snapshot or historical offer does not restore a retired choice; that boundary is [Commands and hints](state-and-server-boundary.md#commands-and-hints).

## Drafts and forms

Draft creation, campaign settings and private presets use React Hook Form with Zod. `defaultValues` belong to the editing entity. A newer query response must not become reactive values that erase unsaved edits. On explicit acceptance of a newer saved revision, reset under control. Keep expected revision, frozen submit body, dirty fields and server revision separate.

Draft saves use a revision fence. On an ambiguous response, GET the latest draft and preserve dirty edits. Draft save is not a charged Storyteller command. There is no autosave and no local private-draft persistence unless a later product decision says so.

Start keeps `?story=` as the recovery anchor. The frozen candidate id, draft revision, locked flag, speed and optional start package are what may be retried, and only after a GET shows the story is not settled.

### Current launch realization (dated, source-observed; no human-UX proof)

Mirrored with provenance from [product entry, Current POC honesty](../../product/experience/entry-and-onboarding.md#current-poc-honesty); the product text stays in place and still owns what the player should understand. Source reads: `apps/web/app/(authenticated)/stories/new/page.tsx`, `stories/launch/page.tsx`, `src/features/stories/launch/use-story-launch.ts`, `packages/story-engine/src/storyteller/launch-publication.ts`.

- **`/stories/new`** (Stories home, Create story) renders one Story Prompt through `StoryLaunchForm`. There is no env-gated alternate launch route. **`/stories/launch`** is a compatibility entry that redirects to `/stories/new`.
- **Server presets only.** The prepared catalogue is shown only when the server supplies presets. An empty list must not fake one. At this source reading the route passes `presets={[]}`, so no catalogue appears.
- **Legacy drafts.** Saved drafts remain on the legacy staged creator at `/stories/[id]`. The Draft and Start contracts above still govern that path.
- **Launch recovery.** The launch hook freezes the request body, submits it as a `PUT` keyed by operation ID, and reads status by that ID. The inspected legacy hook treated a 404 on reload as not submitted and returned to needs-input. This is a dated defective realization, not the selected contract: PX-D01 E1 retains a valid unexpired pointer, locks submission, offers Check and sends nothing automatically.
- **Scripted opening and continuation.** A published launch opening can carry one server-scripted `observe` choice and no character sheet. Choosing it uses the existing campaign action API. A later scene is a scripted Writer continuation, not a live model evaluation. This is source-observed scripted behavior, not live Storyteller or provider proof.

## PX-D01 E1 command and launch lifetimes

**PX-D01 E1 (owner-ratified 2026-11-30):** selected architecture at `202af89fe0efb0678ec48c106405ab8e10bf4ae1`; construction and P1–P6 NOT RUN. Actual Play owns one campaign command hook at story-route scope, with offer-local path keyed separately and persistent frozen-envelope feedback. A synchronous matching attempt guard spans mutation and recovery settlement; retry uses exact URL/body/operation identity, checks owner and resource generation at transport and completion. No new cross-route durability. Now/Journal use inert/hidden inactive leaves; inactive controls cannot dispatch. Historical fork requires active exact story/sequence/passage/checkpoint, valid schema hash (not independent historical hash assurance), `canRespond === false`, matching returned fork ID, synchronous attempt and mount/owner/generation fences. New Journal yields explicit Open, standalone Chamber preserves guarded automatic handoff.

Launch starts checking; one synchronous attempt claimed before digest, one frozen verbatim body and operation ID, same owner/generation and verified conditional pointer reservation/readback before sole PUT. Existing sessionStorage slot is document-local; distinguish absent/present/expired/invalid/unavailable, never treat access failure or unexpired 404 as absence. Compare-remove only exact pointer, never mismatch clear, no automatic resend. Correlate successful status ID/hash (legacy hashless by guarded ID only), reject malformed/non-success bodies, follow up uncertain PUT at most once; pending-only existing poll, one recovery flight. Explicit normal same-tab Open or Create another compare-removes validated ready pointer; modified link is navigation-only. No pointer removal while PUT in flight, no automatic location assign, no new TTL or status schema. Exact lifecycle: [PHYSICAL §3.2](https://github.com/DenisSkulovic/offscreen-rpg/blob/202af89fe0efb0678ec48c106405ab8e10bf4ae1/work/designs/archive/player-experience-renewal/PHYSICAL.md#32-creation-receipt-and-route-lifetime).

The scripted legacy output guard is after request/URL/owner checks and before admission: validate actual `{version: 1, title: "Opening", paragraphs: openingParagraphs(parsed.data)}` through `passageContentSchema.safeParse`, throw `StoryError('invalid', 'legacy_opening_prompt_unsupported')` on failure. Guarded HTTP 400 carries fixed reason; no new durable operation/reservation/staging/mission/publication from that invocation. Preserve 24,000-character public prompt/customPrompt and existing GET/prior admissions; known refusal is not global settlement. Keep rejection explanation over missing GET, retain unresolved pointer and Check. Public 24,001 parser rejection may map to conflict, not the legacy 400. Full-range success and guard retirement belong to FPC-D07; no new receipt/release protocol or legacy generator rehabilitation.

## Wait honesty

The client must be able to show: received, accepted and still running, published, failed, uncertain, and blocked. Model processing time is not fictional progress. A generic waiting label does not imply that a retry, a regeneration or a successful publication happened.

Resolution intent states make that separation explicit in source: `submitting` and `admitted` are in-flight honesty; `awaiting_ack`, `failed`, `blocked`, and `conflict` carry truthful messages tied to the **same** frozen envelope, not a substitute outcome. Pending UI follows mutation and intent status together so “waiting” never stands in for a committed server result.

**Negative:** mounting a screen does not submit an intention. Reconnection does not resume a paused mutation. A conflict does not discard the player's unsaved draft text. Developer Chamber controls are not part of the player command surface. Double submit, a lost response, or acting on a stale offer must not produce a second accepted action or an optimistic committed result—that follows from the single captured envelope, same-payload retry rules, and receipt-led recovery above, not from inventing a parallel submission path.
