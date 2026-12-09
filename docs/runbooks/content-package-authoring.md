# Content package preparation

The `@offscreen/content-packages` workspace reads the reviewed starter release in `content/starter`. It does not publish roots, create stories or select a Library head. Product intent is in [product](../product/README.md); future domain design is not decided by this guide.

The [package README](../../packages/domain/content-packages/README.md) holds the package's requirements and lists its entrypoints and consumers. Markdown cannot grant mechanics, access, clock or spend permission. Checked-in examples do not grant rights to third-party content.

Use a trusted stable directory. The reader rejects traversal, symlinks and special files and bounds every read; it is not an OS sandbox against concurrent hostile ancestor replacement.

## Starter release

`readStarterRelease(dir)` reads `content/starter` once and refuses the whole tree on any invalid item. The schemas under `src/narrative-start`, `src/starter-templates` and `src/starter-release` are exact.

| Content | Format |
| --- | --- |
| Templates | `templates/templates.json` (`offscreen.starter-templates.v1`) lists `key`, `version` (1 to 2,147,483,647), `title`, `summary`, an optional `suggestedProfileKey` and the body file `<key>.md`. A body is well-formed UTF-8 of at most 24,000 UTF-16 units |
| Prepared experience | `experiences/<key>/experience.json` (`offscreen.narrative-start.v1`) with `START.md`, 1 to 32 `documents/*.md`, `opening.md` and its 1 to 4 offered intentions, the invention maximum and recommended values, the preset (a named preset's recommended values must equal its expansion under the maximum; `custom` prescribes none), unique locks (`invention.<domain>` only) and the exact recommended profile release. `START.md` is at most 24,000 UTF-16 units. Texts use LF endings and contain no NUL |
| Inventory | `releases.json` (`offscreen.starter-releases.v1`) records `kind`, `key`, `version`, `digest` and `listed` |

Titles, summaries, document titles and offered intentions contain no NUL and no lone surrogate. A release reads at most 32 MiB in total and holds at most 64 experience directories.

**Inventory rule.** Every item on disk needs an entry with its `(kind, key, version)` and computed digest. Changing a body, document or any field the digest covers therefore needs a new `version` and a new entry (a template's `suggestedProfileKey` is a hint outside its digest); never rewrite a recorded digest. `listed: false` withdraws a release: its pin then resolves as stale. A listed entry with no matching item on disk refuses the whole release (`release-incomplete`); delete files only after delisting.

```bash
pnpm exec turbo run test --filter=@offscreen/content-packages --force
```

The command builds the package and runs its tests, not a product import. Verify starter content with `--force`: Turbo's test inputs do not include `content/`, so without it a content-only edit can return a cached result.

**History check.** The reader cannot see earlier inventories, so append-only history is a repository verification obligation, not automatic CI enforcement. A Change that edits `content/starter` runs this uncached check against its reviewed baseline, and again against the integration target under join custody if the target moved:

```bash
pnpm exec turbo run build --filter=@offscreen/content-packages
pnpm --filter @offscreen/content-packages verify:history <baseline commit or ref>
```

It fails if any `(kind, key, version)` recorded at the baseline is missing or has another digest; `listed` may change and new versions may be added. A baseline it cannot resolve, or one without `content/starter/releases.json`, is a failure. The old fixture pin/publish/instantiate commands and Kubernetes importer route are not a current Library contract. Durable ingestion and publication need new explicit ownership and authorization. Never invent placeholder IDs or claim an immutable object is published merely because it exists.

Previous version: [revision-bound historical record](https://github.com/DenisSkulovic/offscreen-rpg/blob/37b5ca5c62a58a7f2e53dd61590ba792b4a8b1ea/docs/runbooks/content-package-authoring.md).
