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

**Open gaps for T02b (need other units):**

7. No read gives the start's maximum before the first start: the first start sends `maximum: "0"` and learns it from the `maximum_changed` refusal, which the screen shows beside the control; the next click agrees to it. Story Play or the API should publish the start maximum (a read, or on the catalogue) so the first click agrees to a shown amount.
8. The profile catalogue gives `headRevisionId` but the start's profile pin needs the revision number: the Storyteller choice, and the creative-settings panel (the prompt start carries no customization), are removed from the form (STW-12 marked not built); a prepared start's customization and its allowed adjustments (STW-13) are unbuilt.
9. The story summary carries no Storyteller profile name (STW-6 reduced), and the status screen links a failed start to the story page, where Story Play's screen sends the retry (STW-24 marked not built).
10. `apps/web` must change: the status route takes a client key (`/stories/starts/[clientKey]`, `LaunchStatusScreen` prop `clientKey`), and `loadHome` is gone (`loadFirstStoryPage` feeds `HomeScreen`'s `initialHome`, now a story page). The catalogue schemas still come from the legacy `@offscreen/story-play/schemas` until T04.
