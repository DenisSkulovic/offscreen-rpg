# SPR-05 T02 progress

**Built (`packages/web/story-play`):** the echoed-maximum command record (`use-command.ts`: choose and retry, record `{storyId, command}`, pre-admission refusal set, resolution by the story view only); `wire.ts` (the browser's parse of the renewed shapes); `queries.ts` (story view, passage list and read, command POST, archive probe by passage library route); screens on `StoryView` (`passage`, `continuation`, `next`): options with the reported maximum, opening state before passage 1 (SPW-44), failed step with retry, held, blocked reasons only as reported; change-notice stream (`{ storyId }`). Opening and retry panels and quote code removed. Tests rewritten to SPW-1, 2, 5-14, 17, 20, 21, 24, 26, 28, 29, 31, 44; tests citing retired SPW-3, SPW-32, SPW-41 removed.

**Not built:** `packages/web/stories` (STW-16 to STW-25, STW-34, STW-41) untouched; SPW-18, SPW-39 stay not built.

**Decisions 1 and 2 (done):** Story Play owns the response schemas (`packages/domain/story-play/src/renewal/schemas/responses.ts`, temporary entry `@offscreen/story-play/renewal/schemas`, folded by T04); `wire.ts` keeps only the problem, acknowledgement and change-notice parse. `listPassages` returns options in each `PassageSummary` (SP-94 updated); the journal shows them as inert text (SPW-28 built).

**Findings still open:**

3. Problem body assumed to keep `status`, `code` and add `until`/`maximum` (web-http requires `status`); T01 must keep `status` or web-http changes.
4. The event stream frame is assumed to be a JSON `{ storyId }` message and the browser treats `open` as live; T01 to confirm. The `owner` query field is unchanged.
5. `PublicationScreen` keeps the prop name `sequence` (now the passage number) so `apps/web` needs no edit.
6. The story view now carries `mode`, and `next.blocked` may be `writer_busy`; the screens show it.

**Decision 3 (`packages/web/stories`) built (T02b).** Tests written to STW-1 to 3, 5, 7 to 9, 11, 15 to 25, 27 to 29, 34, 41; the retired launch, quote, status-by-launch and home view code and `launch.test.tsx` are deleted (about 3,000 lines). `use-start.ts` is the client-key record (`startInputSchema` is the record; written before sending; one POST on `POST /stories`; a lost answer reads `GET /stories/starts/:clientKey` once and never resends; pre-admission refusals by code and status clear it); `LaunchStatusScreen` takes `{ clientKey, ownerTag, renderFrame }` and shows `StartState` only; Home and My stories read `GET /stories` (Stories' cursor in `next`); `server` exports `fetchStoryPage` and `loadFirstStoryPage` only (STW-40 updated; `loadHome`, `fetchHome` gone). Story Play's `renewal/schemas` entry now exports `StoryPage`.

**T02b follow-up (provider gaps closed in the providers).**

- Story Play: `readStartOffer(actor, mode)` (SP-200, `startOfferSchema` in `./renewal/schemas`) gives the maximum a start must echo and any blocked reason; the form shows it before the first click and the `maximum: "0"` probe is gone. The start's prompt source takes `customization` (creative settings without a ceiling, SP-11); `listStories` gives `profileName` (SP-97). Spec tests added (`start-input.test.ts` PASS; the integration cases in `starting.integration.ts` and `reading.integration.ts` are NOT RUN, they need the database).
- Storyteller: the selectable catalogue gives `headRevision` (the revision number the start names); Story Play's catalogue schema carries it. The Storyteller choice and the creative-settings panel are restored; the status screen retries a failed opening (STW-24).
- `apps/web`: status route is `/stories/starts/[clientKey]`, host props are `clientKey`, Home loads with `loadFirstStoryPage`, telemetry route updated. The e2e specs and fixtures still name `/stories/launches/` and the old launch flow: not touched, they belong to the browser-scenario task.

**Open for the API lane (record):** `GET /stories/start-offer?mode=live|scripted` -> `readStartOffer` (`startOfferSchema`), refusal statuses as the EPIC table (`invalid_input` 400, `mode_unavailable` 422); the selectable catalogue controller must pass `headRevision` through; `POST /stories` and `GET /stories/starts/:clientKey` answer `startStateSchema`.

**Still open:** what a prepared experience fixes is not shown and `writer-settings` has no control (STW-13 partial; the invention adjustments are built); STW-40 reduced to the two loaders because the home read is retired by the renewed contract (Home is built on the story list).

**API lane pass-through (SP-13, CPK-2):** `GET /starter/experiences` must parse `listExperiences()` with `catalogueExperiencesSchema`, whose items now carry `adjustments`, `recommendedInvention` and `inventionMaximum` (the controller already parses with it; the release summary supplies them, no mapping). The start body's prepared `customization` passes through unchanged to `start`; Story Play refuses `customization_not_offered` (already in the refusal list) for a change the experience does not expose. The starter experience is now `bell-beneath-the-tide` version 2 (version 1 delisted): API tests with a pinned version or digest must read it from the release. Story Play's database cases (`starting.integration.ts`) are NOT RUN.
