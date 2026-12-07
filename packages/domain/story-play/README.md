# @offscreen/story-play

Story Play admission, working custody, content and publication. Inactive: no
route, Activity or Worker registration exists. The package root exports the
member-facing archive reads, `verifyPreparedRelease` and
`publishPreparedOpening` (a reviewed prepared experience, no inference). The
caller passes the server's `readStarterRelease` result and an exact pin.
Admission and the other publication bodies are internal.

- `./reads` exports the Journal reads, `listPublications` and `readPublication`: committed
  passages as player DTOs.
- `./schemas` exports the browser-safe publication and command receipt shapes (Zod only).
- `./db` exports the Drizzle tables (`src/db/tables.ts`): admission, attempt,
  command receipt, content, working set, working file, working receipt, working
  revision and tool effect. Cross-package foreign keys use only the public `./db`
  exports of the Stories and Document Collections packages.
- Contract: `work/changes/open/wave-v-writer/wvw-07-story-play-working/CHANGE.md`.

`./progress` is the live-progress surface for hosts: the content-free hint publisher and `openPlayerStream`, which authorizes before every phase read. The phase projection is injected.

`./admission` is the server surface for the HTTP host and the durable executor: quotes, launch and command admissions, the opening body and status reads. Publication bodies are not reachable through it.

## Codec saturation

`CodecBusyError` from `@offscreen/text-versioning` means the process has no codec
capacity now. It is not missing content, corruption, a refusal of the request or a
financial outcome.

- **Writer tools** return a recoverable `busy` refusal for reads, grep, ranked search
  and seal. A write whose effect is not proven stays `unknown`.
- **Publication** (`preparePublication`, `publishGenerated`, `publishPreparedOpening`)
  lets the error through unconverted. Nothing here retries.
- **Rollback boundary.** `preparePublication` only reads. The two publish bodies run in
  the caller's transaction and never commit: the caller must let the error escape that
  transaction, so no publication, edition, draft or attempt change survives. The attempt
  stays `sealed` and the same admission and prepared values stay valid for a later call.
- **Durable retry and settlement** are owned by the caller that provides them (Wave VI).
