# @offscreen/story-play

Story Play admission, working custody and content (WVW-07). Inactive and
fixture-only: no route, Activity, Worker registration, or exported admission or
publish operation exists.

- `./db` exports the Drizzle tables (`src/db/tables.ts`): admission, attempt,
  command receipt, content, working set, working file, working receipt, working
  revision and tool effect. Cross-package foreign keys use only the public `./db`
  exports of the Stories and Document Collections packages.
- Operations arrive in later tasks and stay internal.
- Contract: `work/changes/open/wave-v-writer/wvw-07-story-play-working/CHANGE.md`.
