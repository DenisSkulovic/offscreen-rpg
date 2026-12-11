# Author starter content

**Type:** guide. **Task:** Add or change a prompt template or a prepared experience in the starter release under `content/starter`, and check it. **Reader:** a contributor writing starter content.

The [`@offscreen/content-packages` README](../../packages/domain/content-packages/README.md#requirements) owns the formats, limits, digests and the inventory rule; read it before you edit. Product intent is in the [product documentation](../product/README.md).

## Prerequisites

- Dependencies installed ([run Storyhand locally](fresh-clone-bootstrap.md)). No database or service is needed.
- `<baseline>`: the commit or ref your change starts from, for example `origin/main`.

## Steps

1. Edit the files in `content/starter`:

   | Content | Files |
   | --- | --- |
   | Prompt templates | `templates/templates.json` lists each template; its text is `templates/<key>.md` |
   | Prepared experiences | `experiences/<key>/experience.json`, `START.md`, `opening.md` and the supporting `documents/*.md` |
   | Inventory | `releases.json`, one entry per `(kind, key, version)` with its digest and `listed` |

2. Record the change in `releases.json`. A changed item gets a new `version` and a new inventory entry; never edit a recorded digest. To withdraw an item, set its entry's `listed` to `false`, and delete its files only after that.

3. Build the package and run its tests against the content. `--force` is required: Turbo's test inputs do not include `content/`, so a content-only edit can otherwise return a cached result.

   ```sh
   pnpm exec turbo run test --filter=@offscreen/content-packages --force
   ```

   A new or changed item without a matching entry fails with `release-unrecorded`, or with `release-mismatch`, whose message names the computed digest to record.

4. Check that every entry recorded at the baseline is still there with the same digest:

   ```sh
   pnpm exec turbo run build --filter=@offscreen/content-packages
   pnpm --filter @offscreen/content-packages verify:history <baseline>
   ```

   If the integration target has moved since your baseline, run it again with the target as `<baseline>` before you merge.

## Result

Both commands exit 0. The API serves the new release after its next start.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| The test passes but the change is not checked | Turbo returned a cached result | Rerun with `--force` |
| `release-incomplete` | A listed entry has no files on disk | Restore the files, or delist the entry first |
| `verify:history` fails | A recorded entry disappeared or its digest changed | Restore the recorded item and add the change as a new version |
| The reader refuses a file | A link, a special file or a path outside the tree | Use ordinary files inside `content/starter` |
