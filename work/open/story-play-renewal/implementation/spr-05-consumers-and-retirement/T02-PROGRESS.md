# SPR-05 T02 progress

**Built (`packages/web/story-play`):** the echoed-maximum command record (`use-command.ts`: choose and retry, record `{storyId, command}`, pre-admission refusal set, resolution by the story view only); `wire.ts` (the browser's parse of the renewed shapes); `queries.ts` (story view, passage list and read, command POST, archive probe by passage library route); screens on `StoryView` (`passage`, `continuation`, `next`): options with the reported maximum, opening state before passage 1 (SPW-44), failed step with retry, held, blocked reasons only as reported; change-notice stream (`{ storyId }`). Opening and retry panels and quote code removed. Tests rewritten to SPW-1, 2, 5-14, 17, 20, 21, 24, 26, 28, 29, 31, 44; tests citing retired SPW-3, SPW-32, SPW-41 removed.

**Not built:** `packages/web/stories` (STW-16 to STW-25, STW-34, STW-41) untouched; SPW-18, SPW-39 stay not built.

**Decisions 1 and 2 (done):** Story Play owns the response schemas (`packages/domain/story-play/src/renewal/schemas/responses.ts`, temporary entry `@offscreen/story-play/renewal/schemas`, folded by T04); `wire.ts` keeps only the problem, acknowledgement and change-notice parse. `listPassages` returns options in each `PassageSummary` (SP-94 updated); the journal shows them as inert text (SPW-28 built).

**Findings still open:**

3. Problem body assumed to keep `status`, `code` and add `until`/`maximum` (web-http requires `status`); T01 must keep `status` or web-http changes.
4. The event stream frame is assumed to be a JSON `{ storyId }` message and the browser treats `open` as live; T01 to confirm. The `owner` query field is unchanged.
5. `PublicationScreen` keeps the prop name `sequence` (now the passage number) so `apps/web` needs no edit.
6. The story view now carries `mode`, and `next.blocked` may be `writer_busy`; the screens show it.
