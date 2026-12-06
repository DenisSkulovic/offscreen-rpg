# Content package preparation

The surviving `@offscreen/content-packages` workspace prepares authored world, rule and start bundles. It does not publish roots, create campaigns or select a Library head. Product intent is in [product](../product/README.md); future domain design is not decided by this guide.

The [package README](../../packages/domain/content-packages/README.md) lists the current preparation entrypoints. Read the actual schemas under `src/world`, `src/rules`, `src/start` before authoring to them. `WORLD.md`, `RULES.md`, `START.md`, license declarations, engine pins and activation classes are validated by the relevant preparation path. Prepared document IDs are deterministic; they are not yet interchangeable with every Document Versioning identifier (the known UUID-shape mismatch remains). Markdown cannot grant mechanics, access, clock or spend permission. Checked-in examples do not grant rights to third-party content.

Use a trusted stable directory. Importers reject traversal, symlinks and special files; they are not an OS sandbox against concurrent hostile ancestor replacement. Per authored file limit 512 KiB, aggregate content 8 MiB, descriptor cap 4 MiB separately. See package source for exact schemas and budgets.

```bash
pnpm exec turbo run test --filter=@offscreen/content-packages
```

The command builds the package and runs its tests, not a product import. The old fixture pin/publish/instantiate commands and Kubernetes importer route are not a current Library contract. Durable ingestion and publication need new explicit ownership and authorization. Never invent placeholder IDs or claim an immutable object is published merely because it exists.

Previous version: [revision-bound historical record](https://github.com/DenisSkulovic/offscreen-rpg/blob/37b5ca5c62a58a7f2e53dd61590ba792b4a8b1ea/docs/runbooks/content-package-authoring.md).
