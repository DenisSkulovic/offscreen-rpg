# Monorepo package organization

Navigation for `packages/`: the package families, the workspace inventory and the internal shape every package follows. Each workspace's own README and requirement set own what it does.

## Internal package shape (binding)

Every package follows the fixed vocabulary in [architecture boundaries](../.agents/stacks/typescript/package-shape.md#packages--standard-internal-shape): its entries, folders and root files are listed there and nowhere else. Each package's requirement set names its services and folders ([folder list](../.agents/rules/service-structure.md#the-folder-list)). Create a directory only when it holds real code. No `utils`/`helpers`/`common`/`shared`/`core`/`services`/`types`/`internal` dumping grounds. Apps import packages, never the reverse. Existing layouts that predate the rule are debt; new and materially edited areas conform.

## Families

Use `packages/<family>/<leaf>/` with one family level and short globally unique `@offscreen/<name>` workspace identities; family directories are navigation, not workspaces, dependency permissions or deployment boundaries. The six families are domain (product behavior), ai (reusable inference and agents), commerce (entitlement/spend/settlement), platform (shared application services), foundation (lower-level technical mechanisms) and **web** (browser-side screens and design system; see the [web family law](../.agents/stacks/web/next-app.md#the-web-family--browser-side-packages)). Apps and tools remain their own root families.

pnpm discovers workspaces through `packages/*` and the explicit `packages/<family>/*` globs in `pnpm-workspace.yaml`, without recursive family nesting. A family itself must not have a package manifest. No duplicate workspace names. Physical relocation needs its own path, build, migration and rollback audit.

## Workspace inventory

Each row is one pnpm workspace with a unique `@offscreen/<name>` identity. README-only folders under a family are not workspaces and are listed separately.

| Family         | Workspace (`@offscreen/…`) | Path                                                            |
| -------------- | -------------------------- | --------------------------------------------------------------- |
| **domain**     | admin                      | [domain/admin](domain/admin/)                                   |
|                | account-erasure            | [domain/account-erasure](domain/account-erasure/)               |
|                | story-starters             | [domain/story-starters](domain/story-starters/)             |
|                | illustrations              | [domain/illustrations](domain/illustrations/)                   |
|                | library                    | [domain/library](domain/library/)                               |
|                | stories                    | [domain/stories](domain/stories/)                               |
|                | story-play                 | [domain/story-play](domain/story-play/)                         |
|                | storyteller                | [domain/storyteller](domain/storyteller/)                       |
| **ai**         | agents                     | [ai/agents](ai/agents/)                                         |
|                | model-execution            | [ai/model-execution](ai/model-execution/)                       |
|                | image-jobs                 | [ai/image-jobs](ai/image-jobs/)                                 |
|                | models                     | [ai/models](ai/models/)                                         |
|                | images                     | [ai/images](ai/images/)                                         |
| **commerce**   | usage                      | [commerce/usage](commerce/usage/)                               |
|                | entitlements               | [commerce/entitlements](commerce/entitlements/)                 |
|                | pricing                    | [commerce/pricing](commerce/pricing/)                           |
|                | billing                    | [commerce/billing](commerce/billing/)                           |
| **platform**   | authn                      | [platform/authn](platform/authn/)                               |
|                | document-collections       | [platform/document-collections](platform/document-collections/) |
| **web**        | admin-web                  | [web/admin](web/admin/)                                         |
|                | authn-web                  | [web/authn](web/authn/)                                         |
|                | billing-web                | [web/billing](web/billing/)                                     |
|                | design-system              | [web/design-system](web/design-system/)                         |
|                | document-viewer            | [web/document-viewer](web/document-viewer/)                     |
|                | library-web                | [web/library](web/library/)                                     |
|                | stories-web                | [web/stories](web/stories/)                                     |
|                | story-play-web             | [web/story-play](web/story-play/)                               |
|                | story-workbench-web        | [web/story-workbench](web/story-workbench/)                     |
|                | web-http                   | [web/http](web/http/)                                           |
| **foundation** | cache                      | [foundation/cache](foundation/cache/)                           |
|                | config                     | [foundation/config](foundation/config/)                         |
|                | db                         | [foundation/db](foundation/db/)                                 |
|                | text-versioning            | [foundation/text-versioning](foundation/text-versioning/)       |
|                | temporal-payloads          | [foundation/temporal-payloads](foundation/temporal-payloads/)   |
|                | object-storage             | [foundation/object-storage](foundation/object-storage/)         |
|                | observability              | [foundation/observability](foundation/observability/)           |

The four **commerce** owners are pricing, billing, entitlements and usage. The **ai** family has five workspaces; see [ai/README.md](ai/README.md). `@offscreen/agents` has no API or Web consumer.

## Responsibility candidates

Candidate names and splits below are hypotheses, not implementation assignments. Existing owners remain authoritative until a separately accepted source transition.

| Family   | Candidate package | Owns                                                                                 | Excludes                                   |
| -------- | ----------------- | ------------------------------------------------------------------------------------ | ------------------------------------------ |
| platform | identity/access   | Principals, tenancy, membership, access policies                                     | Creative profile or provider selection     |
| platform | notifications     | User-facing event delivery and preferences                                           | Agent authority                            |
| platform | search/retrieval  | Generic indexing, query and ranking mechanisms if warranted                          | Library visibility policy, canonical facts |
