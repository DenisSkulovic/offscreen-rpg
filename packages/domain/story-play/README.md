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
