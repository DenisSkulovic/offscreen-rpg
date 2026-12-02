# Content packages

`@offscreen/content-packages` reads authored world, rule, and start source
bundles and returns validated **prepared** packages with deterministic document
IDs. It does not persist documents; [Document Versioning](../../foundation/document-versioning/README.md) and [Library](../library/README.md) own durable revision storage.

Preparation validates `WORLD.md`, `RULES.md`, and `START.md`, licenses, engine
pins, activation classes, path limits, and the checks formerly enforced by
legacy manifest schemas. It does not select a campaign head.

## Source layout

| Path | Responsibility |
| --- | --- |
| `src/world/` | World source preparation and schemas |
| `src/rules/` | Rule source preparation and schemas |
| `src/start/` | Start source preparation and activation classification |
| `src/shared/` | Common document validation, deterministic IDs, and Markdown metadata/section utilities |

## Public API

| Export | Purpose |
| --- | --- |
| `prepareWorldPackage` / `prepareWorldPackageDirectory` | World source bundle |
| `prepareRulePackage` / `prepareRulePackageDirectory` | Rule source bundle |
| `prepareStartPackageDirectory` | Start source bundle |
| `stableNamespacedDocumentId` | Deterministic document IDs (unchanged algorithm) |
| `*PackageImportSchema` / `*PackageSourceSchema` | Authoring input validation |
| `prepared*PackageSchema` | Prepared output validation |