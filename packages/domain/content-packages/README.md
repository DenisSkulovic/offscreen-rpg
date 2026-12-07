# Content packages

`@offscreen/content-packages` reads authored world, rule, and start source
bundles and returns validated **prepared** packages with deterministic document
IDs. It also reads the reviewed starter release (templates and prepared
experiences; see the [authoring runbook](../../../docs/runbooks/content-package-authoring.md#starter-release)). It does not persist documents; [Text Versioning](../../foundation/text-versioning/README.md) and [Library](../library/README.md) own durable revision storage.

Preparation validates `WORLD.md`, `RULES.md`, and `START.md`, licenses, engine
pins, activation classes, path limits, and the checks formerly enforced by
legacy manifest schemas. It does not select a campaign head.

Directory importers resolve a canonical package root, validate each declared
relative path component-wise (no `..`, no backslashes, no empty components),
and refuse every symbolic link along the resolved path. Page and document reads
use bounded actual-byte accounting: each file is capped at 512 KiB, aggregate
authored content is capped at 8 MiB per package, and `rule-package.json` /
`start-package.json` descriptors are capped at 4 MiB. Descriptor bytes do not
count toward the 8 MiB content allowance. Importers require a **trusted,
stable source directory** prepared by the caller; they harden ordinary reads
against traversal, symlinks, special files, and oversized content in that tree,
but they are **not** an OS sandbox and do not guarantee containment if a
hostile actor concurrently replaces ancestor directories while imports run.

## Source layout

| Path | Responsibility |
| --- | --- |
| `src/world/` | World source preparation and schemas |
| `src/rules/` | Rule source preparation and schemas |
| `src/start/` | Start source preparation and activation classification |
| `src/narrative-start/` | Prepared experience schema, validation and digest |
| `src/starter-templates/` | Starter template catalogue and digest |
| `src/starter-release/` | Inventory rule and the release reader |
| `src/shared/` | Common document validation, deterministic IDs, and Markdown metadata/section utilities |

## Public API

| Export | Purpose |
| --- | --- |
| `prepareWorldPackage` / `prepareWorldPackageDirectory` | World source bundle |
| `prepareRulePackage` / `prepareRulePackageDirectory` | Rule source bundle |
| `prepareStartPackageDirectory` | Start source bundle |
| `readStarterRelease` | The listed templates and experiences, resolved by exact pin |
| `stableNamespacedDocumentId` | Deterministic document IDs (unchanged algorithm) |
| `*PackageImportSchema` / `*PackageSourceSchema` | Authoring input validation |
| `prepared*PackageSchema` | Prepared output validation |