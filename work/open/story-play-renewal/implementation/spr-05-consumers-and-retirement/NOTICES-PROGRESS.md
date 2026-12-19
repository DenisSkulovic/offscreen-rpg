# Cross-process notices: progress

Built (SP-180 gap): the Worker's `story:<id>:hint` now has a path to the API's subscribers.

- `@offscreen/cache` `RedisSubscriber.subscribePattern(pattern, listener)` (CA-24); the listener gets `(message, channel)`, and `(null, null)` after a reconnect.
- Story Play `StoryPlay.receiveNotices(source)` (`src/renewal/progress/notices.ts`): subscribes to `story:*:hint`, announces each named story to this process's subscribers, and announces to every open subscription after a reconnect. Resolves when subscribed; returns the release.

## How the API composition starts it

After `createStoryPlay(...)` and after `subscriber.connect()` (the `RedisSubscriber` from `createSubscriber`), call once:

```ts
const stopNotices = await storyPlay.receiveNotices(subscriber);
```

Call `stopNotices()` on shutdown, before `subscriber.close()`. It rejects if the subscriber is not connected (CA-12), so start it after `connect()`; with Redis absent the API simply does not call it and readers recover by the 15 s recheck. The subscriber's Redis user needs the existing `&story:*:hint` pattern (a literal `story:*:hint` pattern subscription matches it).

Checks: cache unit 25 pass, Story Play spec unit (SP-180) pass, typecheck PASS, structure PASS. Redis and database NOT RUN. Two SP-150 surface tests in story-play `test:spec` fail on the branch independent of this change.
