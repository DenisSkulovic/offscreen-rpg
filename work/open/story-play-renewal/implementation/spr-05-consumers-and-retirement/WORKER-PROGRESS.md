# Worker side: progress

Built, one commit each, requirements first:

1. WRK-60: the role registers attempt and recovery Activities and the Workflows file and ensures the recovery schedule at start (`roles/story-play-workload.ts`; unit test `test/story-play-workload.test.mjs`).
2. SP-181 (the preview statement; SP-182 is activity diagnostics) and API-74: the Worker publishes each piece on `preview:<attemptId>` of the preview Redis user (`publishPreviewsTo`); the API receives `preview:*` on `PREVIEW_SUBSCRIBER_REDIS_URL` (`receivePreviews`) and feeds the preview hub, which numbers the pieces into `{from,to,text}` batches (SP-149). Spec tests with a fake cache. Both compositions wired. Redis NOT RUN.
3. WRK-61: `STARTER_CONTENT_DIR` named; the dev launcher passes it to the Worker.
4. SP-197 states the MVP step limits (40, 80, 200,000, 5 min).
5. `readPreviewSubscriberUrl` / `PREVIEW_SUBSCRIBER_REDIS_URL` are now needed (step 2); nothing removed. The launcher test keeps unsetting it (previews stay off in dev launches until the ACL user is proven).

## Open
- Release needs: `STARTER_CONTENT_DIR` in `infra/kubernetes/charts/storyhand/templates/worker.yaml` (and the API's; neither sets it). Not written. Preview needs a preview ACL user on both sides if ever enabled.
- Worker `start.test.mjs`: three tests (WRK-51/WRK-50 composition) assert the legacy config shape and fail; test env lacked `STARTER_CONTENT_DIR` (added). Not rewritten.
- Piece numbers are the API hub's, not carried from the Worker; a Redis loss is not visible as a gap.
