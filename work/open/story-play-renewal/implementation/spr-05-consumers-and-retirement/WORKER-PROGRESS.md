# Worker side: progress

Built, one commit each, requirements first:

1. WRK-60: the role registers attempt and recovery Activities and the Workflows file and ensures the recovery schedule at start (`roles/story-play-workload.ts`; unit test `test/story-play-workload.test.mjs`).
2. SP-181 (the preview statement; SP-182 is activity diagnostics) and API-74: the Worker publishes each piece on `preview:<attemptId>` of the preview Redis user (`publishPreviewsTo`); the API receives `preview:*` on `PREVIEW_SUBSCRIBER_REDIS_URL` (`receivePreviews`) and feeds the preview hub, which numbers the pieces into `{from,to,text}` batches (SP-149). Spec tests with a fake cache. Both compositions wired. Redis NOT RUN.
3. WRK-61: `STARTER_CONTENT_DIR` named; the dev launcher passes it to the Worker.
4. SP-197 states the MVP step limits (40, 80, 200,000, 5 min).
5. `readPreviewSubscriberUrl` / `PREVIEW_SUBSCRIBER_REDIS_URL` are now needed (step 2); nothing removed. The launcher test keeps unsetting it (previews stay off in dev launches until the ACL user is proven).

## Follow-up (after the retirement merge)

- Piece numbers: the Worker numbers pieces per attempt from 1 (`publishPreviewsTo`) and publishes `{from,to,text}`; the hub's `receive` keeps them and a batch holds only consecutive pieces, so a piece lost in Redis shows as a gap (SP-149, SP-181). The hub's own numbering (`sink`) is removed. Tests: Story Play spec, fake cache.
- The three WRK-50/WRK-51 start tests are written in the renewed route shape; Worker unit tests 56 pass.
- Chart: `starterContentDir` (default `/app/content/starter`) is set on the API and the Worker (WL-20, chart test). The application images do not carry `content/starter`, and there is no Worker image file: marked not built in WL-20.

## Open

- Preview needs a preview ACL user on both sides if ever enabled; launchers keep previews off.
- Release environment values: nothing written under `infra/environments/release/`; a release must supply the content directory through the image or a volume.
