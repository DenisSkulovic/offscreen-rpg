# Content packages

`@offscreen/content-packages` turns the reviewed starter release (prompt templates) into validated, deterministic, stable values. It stores nothing and decides nothing about stories. **Requirements: [REQUIREMENTS.md](REQUIREMENTS.md)**, which also lists its [services](REQUIREMENTS.md#services) and [files](REQUIREMENTS.md#files); the authoring formats are in the [authoring guide](../../../docs/guides/content-package-authoring.md).

Runtime dependencies: `zod` and `@offscreen/stories`, through its browser-safe `./schemas` entry only.

## Public API and consumers

| Export                                                                                                   | Consumer                                                                                                            |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `createContentPackageServices` (`starterReleases.read`), `StarterRelease`, `StarterPin` | API boot and templates catalogue                                                                                              |
| `TemplateSummary`, `PreparedTemplate` | The shape of `StarterRelease`                                                                                       |
| `StarterReleaseError`, `StarterReleaseErrorCode`                                                         | The refusal contract (`release-unrecorded`, `release-mismatch`, `release-incomplete`); the API fails its boot on it |

The release-owned data and summaries are deeply frozen once, before the release is exposed, and typed `readonly`. Package tests import internal modules from `dist` directly.

## Known gaps

- **Line endings.** CPK-7 requires LF line endings, and nothing checks them: a
  template body with CRLF is accepted.

## Build and test

```bash
pnpm test:unit --filter=@offscreen/content-packages
pnpm test:integration --filter=@offscreen/content-packages
```

Unit specs sit beside their files. The integration tests read real folders,
including the real `content/starter` release; neither needs a service.
