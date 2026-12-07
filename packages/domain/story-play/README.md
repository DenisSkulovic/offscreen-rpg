# @offscreen/story-play

Story Play admission, working custody, content and publication. Inactive: no
route, Activity or Worker registration exists. The package root exports the
member-facing archive reads, `verifyPreparedRelease` and
`publishPreparedOpening` (a reviewed prepared experience, no inference). The
caller passes the server's `readStarterRelease` result and an exact pin.
Admission and the other publication bodies are internal.

- `./db` exports the Drizzle tables (`src/db/tables.ts`): admission, attempt,
  command receipt, content, working set, working file, working receipt, working
  revision and tool effect. Cross-package foreign keys use only the public `./db`
  exports of the Stories and Document Collections packages.
- Contract: `work/changes/open/wave-v-writer/wvw-07-story-play-working/CHANGE.md`.

`./admission` is the server surface for the HTTP host and the durable executor: quotes, launch and command admissions, the opening body and status reads. Publication bodies are not reachable through it.
