# @offscreen/story-play

Story Play admission, working custody, content, writer tools and publication
(Wave V). Inactive and fixture-only: no route, Activity or Worker registration
exists. The package root exports the archive reads, release verification and the
verified prepared opening; admission and the publication bodies are internal.

- `./db` exports the Drizzle tables (`src/db/tables.ts`): admission, attempt,
  command receipt, content, working set, working file, working receipt, working
  revision and tool effect. Cross-package foreign keys use only the public `./db`
  exports of the Stories and Document Collections packages.
- Contract: [WVW-07](../../../work/changes/archive/2026-12/other/2026-12-06--wvw-07-story-play-working/CHANGE.md).

## Retrieval and effect settlement

**Settlement.** `read_file`, `list_files`, `grep`, `search_documents`,
`document_history` and `list_changes` settle through `src/effects/settle-read.ts`:
the final result is validated against the tool's output contract and byte bound,
its bytes are stored as authoritative story content, and one effect row with the
digest and served observations commits under the shared content scope lock and
the member and attempt fence. Nothing is delivered before that commit.

- Every Story Play source digest of a result must be live at settlement: erased is
  `content-erased`, missing is corruption.
- A successful read row is final. A later call on that effect key, or on a key held
  by another tool or intent, is `effect-held` with no new bytes. A reserved, invoked
  or recoverably refused row of the same call may still settle.
- Lost authority replaces any other refusal and writes no row. An uncertain commit
  is not retried. An unknown error writes no row. Refusals are classified in
  `src/working/refusals.ts`.

**Mutations.** The provider reads of `write_file`, `edit_file` and `delete` are
preparation: they write no row and grant nothing. An applied mutation commits its
row with its receipt. A call known to have applied nothing records a receiptless
outcome (`src/writer/file-writes.ts`); where Mastra answered it with text, as for
an unmatched edit, the model gets recoverable `no-change` with that text, bounded.
Unknown outcomes, denied calls and invalid input record nothing.

**Read-before-write** comes only from a settled `read_file` that delivered a working
document body, keyed by scope and document id. Mastra drops that record after any
`edit_file` that returns, so the next edit needs a fresh read.

**Observations and at hand.** `working:<area>` at the effective revision,
`adoption:<collection_id>@<edition>`, and `draft`. Only successful `read_file`
observations and accepted supporting changes are at hand; search and grep
observations are evidence only.

**Grep and ranked search** read lock-free from one `REPEATABLE READ` snapshot. Grep
mounts share the snapshot, one matcher and one deadline; candidates are ordered by
path then line and cut once; a failing mount discards all of them. The first
metadata page merges the masked base page with live working documents.

### Known limitations

- **Derivative withdrawal.** A settled result is its own content row, file bodies
  included. Erasing a source digest does not erase these copies and nothing links
  them.
- **Storage growth.** Each successful read stores up to its output bound, with no
  release path.
- **No result replay.** A lost acknowledgement leaves the stored result unrecovered;
  repeating an applied `edit_file` on the same key returns Mastra's text.
- **Metadata paging.** A base item pushed off the first metadata page by a working
  item is not on the next base cursor page; the page reports `incomplete`.
- **Truncated reads.** Mastra cuts a long `read_file` result by tokens; the read
  still permits editing the whole document.

## Codec saturation

`CodecBusyError` from `@offscreen/text-versioning` means the process has no codec
capacity now. It is not missing content, corruption, a refusal of the request or a
financial outcome.

- **Writer tools** return a recoverable `busy` refusal for reads, grep, ranked search
  and seal. A write whose effect is not proven stays `unknown`.
- **Publication** (`preparePublication`, `publishGenerated`, `commitPreparedOpening`,
  `publishPreparedOpening`)
  lets the error through unconverted. Nothing here retries.
- **Rollback boundary.** `preparePublication` only reads. The publish bodies run in
  the caller's transaction and never commit: the caller must let the error escape that
  transaction, so no publication, edition, draft or attempt change survives. The attempt
  stays `sealed` and the same admission and prepared values stay valid for a later call.
- **Durable retry and settlement** are owned by the caller that provides them (Wave VI).
