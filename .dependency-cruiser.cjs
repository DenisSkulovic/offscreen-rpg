/**
 * dependency-cruiser configuration for `pnpm lint:deps` (MONO-D01-05).
 *
 * - The graph follows runtime edges into each dependency's emitted `dist`, so
 *   a completed `pnpm build` is required first; a missing `dist` is reported as
 *   unresolvable rather than passing silently.
 * - The Next `@/` alias is deliberately unresolvable: no `tsConfig` is set, so
 *   TypeScript `paths` cannot bypass package `exports`. Adopting `@/` needs an
 *   explicit rule change here.
 */

// Shared path fragments, defined once.
const PKG = '(apps|tools)/[^/]+|packages/[^/]+/[^/]+';
const TEST_FILES = '(^|/)tests?/|\\.(test|spec|stories)\\.[cm]?[jt]sx?$';
const PRODUCTION_SOURCE = `^(${PKG})/(src|app)/`;

// Browser roots: web-family package source, excluding server-only folders and tests.
// `'use client'` files under apps/web are NOT graph roots: dependency-cruiser cannot read
// directives. They are covered by ESLint (offscreen-web/no-client-server-reach, webBackendPatterns).
const BROWSER_ROOT = {
  path: '^packages/web/[^/]+/src/',
  pathNot: ['/server/', TEST_FILES],
};
// Safe `./schemas` subpaths: matches both the file (`dist/src/schemas.js`) and a `schemas/` directory.
const SCHEMAS_SOURCE = '^packages/[^/]+/[^/]+/(dist/)?src/schemas';
const NODE_MODULE = (names) => `(^|/)node_modules/(${names})(/|$)`;
const SERVER_EXTERNALS = NODE_MODULE(
  'drizzle-orm|pg|postgres|@better-auth/drizzle-adapter|@nestjs/[^/]+|@temporalio/(worker|activity|client)|server-only',
);
// `better-auth` server root only; client subpaths such as `better-auth/react` stay allowed.
const BETTER_AUTH_SERVER_ROOT =
  '(^|/)node_modules/better-auth/dist/index\\.[cm]?js$';
const DB_ACCESS = [
  '^packages/foundation/db/',
  '^packages/platform/authn/dist/src/index\\.js$',
  '/db/',
  NODE_MODULE('drizzle-orm|pg|postgres|@neondatabase/serverless'),
];

const RETIRED_WORKSPACES =
  'application|contracts|identity-persistence|story-persistence|story-engine|game|workflows|lab-interface|game-authority-protocol';
// Retired @offscreen/db export subpaths.
const RETIRED_DB_SUBPATHS =
  'schema|terminal-auth-schema|draft-schema|generation-schema|story-schema|launch-schema|campaign-schema|storyteller-schema|admin-schema|qa-schema|outbox-schema|outbox|outbox-relay';

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-unresolvable',
      comment:
        'Every workspace import must resolve through package `exports`: catches unknown workspace packages, non-exported subpaths, deleted packages and missing builds.',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true, path: '^@offscreen/' },
    },
    {
      name: 'no-unresolvable',
      comment: 'Every other import must resolve.',
      // Non-workspace unresolved imports remain warn until current remaining findings are reconciled by their owners. RH-03 retires the obsolete verification pg importer; do not install pg for it or infer zero findings.
      severity: 'warn',
      from: {},
      to: { couldNotResolve: true, pathNot: '^@offscreen/' },
    },
    {
      name: 'no-undeclared',
      comment:
        'Third-party imports must be declared in the importing package manifest (root-hoisted packages do not count).',
      severity: 'error',
      from: {},
      to: { dependencyTypes: ['npm-no-pkg', 'npm-unknown'] },
    },
    {
      name: 'no-dev-dep-in-production',
      comment:
        'Production source imports only `dependencies` and `peerDependencies`; a module also declared in either (for example a peer that is a devDependency for tests) is allowed.',
      severity: 'error',
      from: { path: PRODUCTION_SOURCE, pathNot: TEST_FILES },
      to: {
        dependencyTypes: ['npm-dev'],
        dependencyTypesNot: ['npm', 'npm-peer'],
      },
    },
    {
      name: 'no-cross-package-relative',
      comment:
        'A relative or absolute file import must stay inside its own workspace; import another workspace by package name.',
      // Stays warn: relative imports into `infra/` (not a workspace, no public export); 64 findings observed before the RH-03 retirement, not a current total. Owners: INFRA and verification. Flips to error when those imports are retired or `infra/` exports a public surface.
      severity: 'warn',
      from: { path: `^(${PKG})/` },
      to: { dependencyTypes: ['local'], pathNot: '^$1/' },
    },
    {
      name: 'no-cycle',
      comment: 'No circular runtime imports.',
      // Stays warn: findings in `infra/platform/observability` (INFRA). Flips to error when they are broken or retired.
      severity: 'warn',
      from: {},
      to: { circular: true },
    },
    {
      name: 'no-import-app',
      comment:
        "Apps are composition roots; nothing imports another workspace's app. The one exception (tools/api-integration) is checked by no-import-app-api-integration.",
      severity: 'error',
      from: { path: `^(${PKG})/`, pathNot: '^tools/api-integration/' },
      to: { path: '^apps/', pathNot: '^$1/' },
    },
    {
      name: 'no-import-app-api-integration',
      comment:
        'tools/api-integration may import only @offscreen/api exports ./app and ./config (resolved dist/src/app.js and dist/src/config/env.schema.js).',
      severity: 'error',
      from: { path: '^tools/api-integration/' },
      to: {
        path: '^apps/',
        pathNot: [
          '^tools/api-integration/',
          '^apps/api/dist/src/app\\.js$',
          '^apps/api/dist/src/config/env\\.schema\\.js$',
        ],
      },
    },
    {
      name: 'no-import-tool',
      comment: 'Runtime (apps and packages) never reaches tools/.',
      severity: 'error',
      from: { path: '^(apps|packages)/' },
      to: { path: '^tools/' },
    },
    {
      name: 'retired-identity',
      comment:
        'Retired workspace names (specifier or resolved directory) and retired @offscreen/db subpaths stay denied even if an alias returns.',
      severity: 'error',
      from: {},
      to: {
        path: [
          `(^|/)(node_modules/)?@offscreen/(${RETIRED_WORKSPACES})(/|$)`,
          `(^|/)(node_modules/)?@offscreen/db/(${RETIRED_DB_SUBPATHS})$`,
          `^packages/[^/]+/(${RETIRED_WORKSPACES})/`,
        ],
      },
    },
    // ---- Boundary, purity and protected-entrypoint rules (MONO-D01-05 T04) ----
    // sql-free overlaps the target lists of browser-no-server and schemas-pure on purpose: each
    // rule carries a distinct legacy code, and entitlements purity is not a browser root.
    {
      name: 'browser-no-server',
      comment:
        'Browser roots (web package source outside /server/) never import core modules, server libraries, non-web workspace files outside a schemas closure, or any /server/ path.',
      severity: 'error',
      from: BROWSER_ROOT,
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'browser-no-server',
      comment: 'See first browser-no-server rule: server libraries.',
      severity: 'error',
      from: BROWSER_ROOT,
      to: { path: [SERVER_EXTERNALS, BETTER_AUTH_SERVER_ROOT] },
    },
    {
      name: 'browser-no-server',
      comment:
        'See first browser-no-server rule: non-web workspace files and /server/ paths.',
      severity: 'error',
      from: BROWSER_ROOT,
      to: {
        path: ['^(packages/(?!web/)|apps/|tools/)', '/server/'],
        pathNot: SCHEMAS_SOURCE,
      },
    },
    {
      name: 'schemas-pure',
      comment:
        'A `./schemas` closure stays browser-safe: no core modules, server libraries, @offscreen/db or /db/ paths.',
      // Stays warn: 1 finding, `packages/commerce/usage/src/schemas.ts` imports `node:crypto`. Owner: Usage (a purity decision, not an import fix). Flips to error when resolved.
      severity: 'warn',
      from: { path: SCHEMAS_SOURCE },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'schemas-pure',
      comment:
        'See first schemas-pure rule: server libraries, db package and /db/ paths.',
      // Stays warn: 1 finding, `packages/commerce/usage/src/schemas.ts` imports `node:crypto`. Owner: Usage (a purity decision, not an import fix). Flips to error when resolved.
      severity: 'warn',
      from: { path: SCHEMAS_SOURCE },
      to: {
        path: [
          SERVER_EXTERNALS,
          BETTER_AUTH_SERVER_ROOT,
          '^packages/foundation/db/',
          '/db/',
        ],
      },
    },
    {
      name: 'web-peer-isolation',
      comment:
        'A web package imports no other web package except the shared leaves design-system and document-viewer, and the downward HTTP transport.',
      severity: 'error',
      from: { path: '^packages/web/([^/]+)/', pathNot: TEST_FILES },
      to: {
        path: '^packages/web/',
        pathNot: [
          '^packages/web/$1/',
          '^packages/web/design-system/',
          // The shared presentational viewer (PLIB §2.3).
          '^packages/web/document-viewer/',
          // Shared native JSON transport. It may not import back; see web-http-leaf.
          '^packages/web/http/',
        ],
      },
    },
    {
      name: 'web-http-leaf',
      comment:
        'The shared HTTP transport is a downward-only leaf: no feature, design-system, document-viewer or other web UI import.',
      severity: 'error',
      from: { path: '^packages/web/http/', pathNot: TEST_FILES },
      to: { path: '^packages/web/(?!http/)' },
    },
    {
      name: 'workflow-deterministic',
      comment:
        'Graph pre-check only (the Temporal bundler and replay tests stay the authority): workflow code reaches no core module, activity, database, provider SDK or Temporal activity/client/worker.',
      severity: 'error',
      from: {
        path: '(^|/)src/workflows/|\\.workflow\\.ts$',
        pathNot: TEST_FILES,
      },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'workflow-deterministic',
      comment:
        'See first workflow-deterministic rule: non-deterministic targets.',
      severity: 'error',
      from: {
        path: '(^|/)src/workflows/|\\.workflow\\.ts$',
        pathNot: TEST_FILES,
      },
      to: {
        path: [
          '/activities/',
          '^packages/foundation/db/',
          NODE_MODULE(
            'drizzle-orm|pg|@ai-sdk/[^/]+|@openrouter/[^/]+|openai|@anthropic-ai/[^/]+|@temporalio/(activity|client|worker)',
          ),
        ],
      },
    },
    {
      name: 'testing-subpath-test-only',
      comment:
        'The object-storage and temporal-payloads `./testing` exports are imported only from test files.',
      severity: 'error',
      from: { pathNot: TEST_FILES },
      to: {
        path: '^packages/foundation/(object-storage|temporal-payloads)/dist/testing\\.js$',
      },
    },
    {
      name: 'sql-free',
      comment:
        'Browser roots, schemas closures and entitlements source reach no database access. Overlaps browser-no-server/schemas-pure targets on purpose (distinct legacy code). Edges from tools to @offscreen/db-migrations are unchecked.',
      severity: 'error',
      from: {
        path: [
          BROWSER_ROOT.path,
          SCHEMAS_SOURCE,
          '^packages/commerce/entitlements/src/',
        ],
        pathNot: ['/server/', TEST_FILES],
      },
      to: { path: DB_ACCESS },
    },
    {
      name: 'db-package-leaf',
      comment:
        '@offscreen/db production source imports no workspace package except @offscreen/config (test and stories files are excluded).',
      severity: 'error',
      from: {
        path: '^packages/foundation/db/src/',
        pathNot: '(^|/)tests?/|\\.(test|spec|stories)\\.[cm]?[jt]sx?$',
      },
      to: {
        path: '^(apps/|tools/|packages/)',
        pathNot: ['^packages/foundation/db/', '^packages/foundation/config/'],
      },
    },
    {
      name: 'db-subpaths',
      comment:
        '@offscreen/db exposes only `.` and `./migrate`; any other resolved file is a forbidden subpath (no-unresolvable is the primary guard).',
      severity: 'error',
      from: { pathNot: '^packages/foundation/db/' },
      to: {
        path: '^packages/foundation/db/',
        pathNot:
          '^packages/foundation/db/dist/src/(index|migrations/migrate)\\.js$',
      },
    },
    {
      name: 'domain-no-nestjs',
      comment:
        'Domain packages stay framework-free; NestJS modules, controllers and guards are composed outside packages/domain.',
      severity: 'error',
      from: { path: '^packages/domain/' },
      to: { path: '(^|/)@nestjs/' },
    },
    // ---- Restricted subpaths: one entry per accepted restriction. ----
    {
      name: 'usage-composition-importers',
      comment:
        '@offscreen/usage/composition is imported only by story-play and by Usage itself, tests included.',
      severity: 'error',
      from: { pathNot: '^packages/(domain/story-play|commerce/usage)/' },
      to: {
        path: '^packages/commerce/usage/dist/src/composition/index\\.js$',
      },
    },
    {
      name: 'usage-administration-importers',
      comment:
        '@offscreen/usage/administration is imported only by the Admin domain package and by Usage itself, tests included.',
      severity: 'error',
      from: { pathNot: '^packages/(domain/admin|commerce/usage)/' },
      to: {
        path: '^packages/commerce/usage/dist/src/account-administration\\.js$',
      },
    },
  ],
  options: {
    preserveSymlinks: false,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default'],
    },
    tsPreCompilationDeps: false,
    combinedDependencies: false,
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(\\.next|\\.turbo|coverage|build)/' },
  },
};
