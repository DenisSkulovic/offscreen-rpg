# MONO-D01-03 | Source map

Planning base `main` `6bd3621a11feb8653702ed95ec1c311c22f27ff7` (source snapshot `3f3b228d05951c823bab6bc1f717b13518e069b3`; executable paths unchanged through planning base by GitHub compare). [accepted target](../../../../../designs/open/monorepo-engineering/OWNER-ACCEPTANCE.md) · [review](../../../../../designs/open/monorepo-engineering/AB-REVIEW.md). [Group](../../../../open/monorepo-engineering/README.md). Local dirty paths unobserved. No source authorization yet.

Current exact selected default catalog (no peers, no Zod):

- `@ai-sdk/provider`: `4.0.39`
- `@testing-library/dom`: `10.4.1`
- `@testing-library/jest-dom`: `6.9.1`
- `@testing-library/react`: `16.3.2`
- `@testing-library/user-event`: `14.6.1`
- `@types/node`: `22.20.3`
- `@types/react`: `19.3.0`
- `@types/react-dom`: `19.3.0`
- `@vitejs/plugin-react`: `4.7.0`
- `better-auth`: `1.7.5`
- `drizzle-orm`: `0.45.2`
- `happy-dom`: `18.0.1`
- `next`: `16.3.5`
- `react`: `19.3.0`
- `react-dom`: `19.3.0`
- `redis`: `5.8.2`
- `typescript`: `5.9.3`
- `vite`: `7.3.8`
- `vitest`: `3.2.7`

Manifest write matrix (baseline, exact):

| Path | Keys |
|---|---|
| `package.json` | `devDependencies.typescript` |
| `apps/api/package.json` | `dependencies.better-auth`, `devDependencies.@types/node`, `devDependencies.typescript` |
| `apps/web/package.json` | `dependencies.next`, `dependencies.react`, `dependencies.react-dom`, `devDependencies.@testing-library/dom`, `devDependencies.@testing-library/jest-dom`, `devDependencies.@testing-library/react`, `devDependencies.@testing-library/user-event`, `devDependencies.@types/node`, `devDependencies.@types/react`, `devDependencies.@types/react-dom`, `devDependencies.@vitejs/plugin-react`, `devDependencies.happy-dom`, `devDependencies.typescript`, `devDependencies.vite`, `devDependencies.vitest` |
| `apps/worker/package.json` | `devDependencies.@types/node`, `devDependencies.typescript` |
| `packages/ai/agents/package.json` | `dependencies.@ai-sdk/provider`, `devDependencies.@types/node`, `devDependencies.typescript` |
| `packages/ai/models/package.json` | `dependencies.@ai-sdk/provider`, `devDependencies.@types/node`, `devDependencies.typescript` |
| `packages/commerce/entitlements/package.json` | `devDependencies.@types/node`, `devDependencies.typescript` |
| `packages/domain/content-packages/package.json` | `devDependencies.@types/node`, `devDependencies.typescript` |
| `packages/foundation/cache/package.json` | `dependencies.redis`, `devDependencies.@types/node`, `devDependencies.typescript` |
| `packages/foundation/db/package.json` | `dependencies.drizzle-orm`, `devDependencies.@types/node`, `devDependencies.typescript` |
| `packages/foundation/text-versioning/package.json` | `devDependencies.@types/node`, `devDependencies.typescript` |
| `packages/foundation/object-storage/package.json` | `devDependencies.@types/node`, `devDependencies.typescript` |
| `packages/foundation/observability/package.json` | `devDependencies.@types/node`, `devDependencies.typescript` |
| `packages/platform/authn/package.json` | `dependencies.better-auth`, `dependencies.drizzle-orm`, `devDependencies.@types/node`, `devDependencies.typescript` |
| `packages/platform/storyteller-developer/package.json` | `devDependencies.@types/node`, `devDependencies.typescript` |
| `packages/web/authn/package.json` | `dependencies.better-auth`, `devDependencies.@testing-library/dom`, `devDependencies.@testing-library/jest-dom`, `devDependencies.@testing-library/react`, `devDependencies.@testing-library/user-event`, `devDependencies.@types/node`, `devDependencies.@types/react`, `devDependencies.@types/react-dom`, `devDependencies.@vitejs/plugin-react`, `devDependencies.happy-dom`, `devDependencies.next`, `devDependencies.react`, `devDependencies.react-dom`, `devDependencies.typescript`, `devDependencies.vite`, `devDependencies.vitest` |
| `tools/api-integration/package.json` | `dependencies.better-auth`, `dependencies.drizzle-orm`, `devDependencies.@types/node`, `devDependencies.typescript` |
| `tools/db-migrations/package.json` | `dependencies.drizzle-orm`, `devDependencies.@types/node`, `devDependencies.typescript` |
| `tools/verification/package.json` | `dependencies.redis` |

`pnpm-workspace.yaml` seven Temporal overrides, drizzle patch, allowBuilds; lockfile 20 importers incl root, no source-census mismatches. `.npmrc` engine-strict/save-exact unchanged. `infra/images/Dockerfile.api` and `.web` prune and copy json then frozen install, full then filtered build, API additional prod install. `infra/verification/release-acceptance/content-bootstrap/build.sh` retained legacy prune caller; no mutation. Full workspace proof alone is insufficient. New capability manifests may land before release, so planner rebind exact matrix after custody, no broad worker census.
