# Content package preparation

The `@offscreen/content-packages` workspace reads the reviewed starter release in `content/starter`. It still contains the traditional world, rule and start importers described below; their retirement is approved and they are no product path. It does not publish roots, create stories or select a Library head. Product intent is in [product](../product/README.md); future domain design is not decided by this guide.

The [package README](../../packages/domain/content-packages/README.md) holds the package's requirements and lists its entrypoints and consumers. Read the actual schemas under `src/world`, `src/rules`, `src/start` before authoring to them. `WORLD.md`, `RULES.md`, `START.md`, license declarations, engine pins and activation classes are validated by the relevant preparation path. Prepared document IDs are deterministic and UUID-shaped, not RFC 9562 version-5 UUIDs; no current store consumes them. Markdown cannot grant mechanics, access, clock or spend permission. Checked-in examples do not grant rights to third-party content.

Use a trusted stable directory. Importers reject traversal, symlinks and special files; they are not an OS sandbox against concurrent hostile ancestor replacement. Per authored file limit 512 KiB, aggregate content 8 MiB, descriptor cap 4 MiB separately. See package source for exact schemas and budgets.

## Starter release

`readStarterRelease(dir)` reads `content/starter` once and refuses the whole tree on any invalid item. The schemas under `src/narrative-start`, `src/starter-templates` and `src/starter-release` are exact.

| Content | Format |
| --- | --- |
| Templates | `templates/templates.json` (`offscreen.starter-templates.v1`) lists `key`, `version`, `title`, `summary`, an optional `suggestedProfileKey` and the body file `<key>.md`. A body is well-formed UTF-8 of at most 24,000 UTF-16 units |
| Prepared experience | `experiences/<key>/experience.json` (`offscreen.narrative-start.v1`) with `START.md`, 1 to 32 `documents/*.md`, `opening.md` and its 1 to 4 offered intentions, the invention maximum and recommended values, the preset, locks (`invention.<domain>` only) and the exact recommended profile release. Texts use LF endings and contain no NUL |
| Inventory | `releases.json` (`offscreen.starter-releases.v1`) records `kind`, `key`, `version`, `digest` and `listed` |

**Inventory rule.** Every item on disk needs an entry with its `(kind, key, version)` and computed digest. Changing a body, document or any field the digest covers therefore needs a new `version` and a new entry (a template's `suggestedProfileKey` is a hint outside its digest); never rewrite a recorded digest. `listed: false` withdraws a release: its pin then resolves as stale. The reader does not detect a listed entry whose files are gone.

```bash
pnpm exec turbo run test --filter=@offscreen/content-packages
```

The command builds the package and runs its tests, not a product import. The old fixture pin/publish/instantiate commands and Kubernetes importer route are not a current Library contract. Durable ingestion and publication need new explicit ownership and authorization. Never invent placeholder IDs or claim an immutable object is published merely because it exists.

Previous version: [revision-bound historical record](https://github.com/DenisSkulovic/offscreen-rpg/blob/37b5ca5c62a58a7f2e53dd61590ba792b4a8b1ea/docs/runbooks/content-package-authoring.md).
