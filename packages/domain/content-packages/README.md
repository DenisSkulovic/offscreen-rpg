# Content packages

`@offscreen/content-packages` turns the reviewed starter release (the ready-made Story Prompts) into validated, deterministic, stable values. It stores nothing and decides nothing about stories. **Requirements: [REQUIREMENTS.md](REQUIREMENTS.md)**, which also lists its [services](REQUIREMENTS.md#services) and [folders](REQUIREMENTS.md#folders); the authoring formats are in the [authoring guide](../../../docs/guides/content-package-authoring.md).

Runtime dependencies: `zod` and `@offscreen/stories`, through its browser-safe `./schemas` entry only.

## Notes

- The refusals and the public surface are under [Interface](REQUIREMENTS.md#interface).
- What a release returns is frozen before anybody sees it (CPK-15) and typed `readonly`.

## Build and test

```bash
pnpm test:unit --filter=@offscreen/content-packages
pnpm test:integration --filter=@offscreen/content-packages
```

Unit specs sit beside their files, and one of them reads the real
`content/starter` release. The integration tests read real folders with links in
them. Neither needs a service.
