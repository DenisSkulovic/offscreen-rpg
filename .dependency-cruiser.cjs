/**
 * dependency-cruiser configuration for `pnpm lint:deps` (MONO-D01-05).
 *
 * - The graph follows runtime edges into each dependency's emitted `dist`, so
 *   a completed `pnpm build` is required first; a missing `dist` is reported as
 *   unresolvable rather than passing silently.
 * - TypeScript `baseUrl` and `paths` resolve through `apps/web/tsconfig.json`:
 *   its `@/` and `@story-host` aliases name files inside `apps/web`; from any
 *   other workspace they resolve into `apps/web` and `no-import-app` refuses them.
 * - Type-only imports are edges too, for every law but two: workflow determinism
 *   (Temporal's own pattern imports activity types into workflows) and cycles
 *   (a cycle closed only through `import type` does not exist at runtime).
 * - Declared dependencies are lint's (`import-x/no-extraneous-dependencies`),
 *   which checks every file.
 * - Every rule is an error (engineering environment: architecture laws are
 *   enforced, no hidden debt).
 */

// Shared path fragments, defined once.
const PKG = '(apps|tools)/[^/]+|packages/[^/]+/[^/]+';
const TEST_FILES = '(^|/)tests?/|\\.(test|spec|stories)\\.[cm]?[jt]sx?$';
// A built package exports from `dist/`, a web package from its source.
const TESTING_EXPORT =
  '^packages/[^/]+/[^/]+/(dist/(src/)?testing(\\.js$|/)|src/testing(\\.ts$|/))';

// Browser roots: web-family package source, excluding server-only folders and tests.
// `'use client'` files under apps/web are NOT graph roots: dependency-cruiser cannot read
// directives. Lint's offscreen-web/no-client-server-reach covers them, one import at a time.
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
      severity: 'error',
      from: {},
      to: { couldNotResolve: true, pathNot: '^@offscreen/' },
    },
    {
      name: 'no-cross-package-relative',
      comment:
        'A relative or absolute file import must stay inside its own workspace; import another workspace by package name.',
      severity: 'error',
      from: { path: `^(${PKG})/` },
      to: { dependencyTypes: ['local'], pathNot: '^$1/' },
    },
    {
      name: 'no-cycle',
      comment:
        'No circular runtime imports (type-only edges are erased at runtime).',
      severity: 'error',
      from: {},
      to: {
        dependencyTypesNot: ['type-only'],
        circular: true,
        viaOnly: { dependencyTypesNot: ['type-only'] },
      },
    },
    {
      name: 'no-import-app',
      comment:
        "Apps are composition roots; nothing imports another workspace's app.",
      severity: 'error',
      from: { path: `^(${PKG})/` },
      to: { path: '^apps/', pathNot: '^$1/' },
    },
    {
      name: 'no-import-tool',
      comment: 'Runtime (apps and packages) never reaches tools/.',
      severity: 'error',
      from: { path: '^(apps|packages)/' },
      to: { path: '^tools/' },
    },
    // ---- Boundary, purity and protected-entrypoint rules (MONO-D01-05 T04) ----
    // sql-free overlaps the target lists of browser-no-server and schemas-pure on purpose: each
    // rule carries a distinct legacy code.
    {
      name: 'browser-no-server',
      comment:
        'Browser roots (web package source outside /server/) never import core modules, server libraries, non-web workspace files outside a schemas closure, or any /server/ path.',
      severity: 'error',
      from: BROWSER_ROOT,
      to: {
        dependencyTypes: ['core'],
      },
    },
    {
      name: 'browser-no-server',
      comment: 'See first browser-no-server rule: server libraries.',
      severity: 'error',
      from: BROWSER_ROOT,
      to: {
        path: [SERVER_EXTERNALS, BETTER_AUTH_SERVER_ROOT],
      },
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
      severity: 'error',
      from: { path: SCHEMAS_SOURCE, pathNot: TEST_FILES },
      to: {
        dependencyTypes: ['core'],
      },
    },
    {
      name: 'schemas-pure',
      comment:
        'See first schemas-pure rule: server libraries, db package and /db/ paths.',
      severity: 'error',
      from: { path: SCHEMAS_SOURCE, pathNot: TEST_FILES },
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
      to: {
        dependencyTypesNot: ['type-only'],
        dependencyTypes: ['core'],
      },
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
        dependencyTypesNot: ['type-only'],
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
        'A package `./testing` export is imported only from test files; the files behind it may import each other.',
      severity: 'error',
      from: { pathNot: [TEST_FILES, TESTING_EXPORT] },
      to: { path: TESTING_EXPORT },
    },
    {
      name: 'web-package-one-entry',
      comment:
        "A web package's entries are for others: a file inside it imports the file it needs, so a second barrel has no use.",
      severity: 'error',
      from: { path: '^packages/web/([^/]+)/src/', pathNot: TEST_FILES },
      to: { path: '^packages/web/$1/src/(.+/index|index)\\.tsx?$' },
    },
    {
      name: 'sql-free',
      comment:
        'Browser roots and schemas closures reach no database access. Overlaps browser-no-server/schemas-pure targets on purpose (distinct legacy code). Edges from tools to @offscreen/db-migrations are unchecked.',
      severity: 'error',
      from: {
        path: [BROWSER_ROOT.path, SCHEMAS_SOURCE],
        pathNot: ['/server/', TEST_FILES],
      },
      to: {
        path: DB_ACCESS,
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
    {
      name: 'design-system-leaf',
      comment:
        'The design system is a neutral leaf: no workspace, app, Next or auth imports (moved from lint).',
      severity: 'error',
      from: { path: '^packages/web/design-system/src/', pathNot: TEST_FILES },
      to: {
        path: ['^(apps|tools|packages)/', NODE_MODULE('next|better-auth')],
        pathNot: '^packages/web/design-system/',
      },
    },
    {
      name: 'web-app-no-backend',
      comment:
        'apps/web mounts screens and calls the API: from server packages it imports only their browser-safe `./schemas`; its own telemetry (`instrumentation.ts`) uses @offscreen/observability.',
      severity: 'error',
      from: { path: '^apps/web/' },
      to: {
        path: '^packages/(?!web/)',
        pathNot: [SCHEMAS_SOURCE, '^packages/foundation/observability/'],
      },
    },
    // ---- Restricted subpaths: one entry per accepted restriction. ----
    {
      name: 'usage-composition-importers',
      comment:
        '@offscreen/usage/composition is imported only by story-play, illustrations, model-execution, image-jobs and by Usage itself, tests included.',
      severity: 'error',
      from: {
        pathNot:
          '^packages/(domain/story-play|domain/illustrations|ai/model-execution|ai/image-jobs|commerce/usage)/',
      },
      to: {
        path: '^packages/commerce/usage/dist/src/public/composition\\.index\\.js$',
      },
    },
    {
      name: 'usage-administration-importers',
      comment:
        '@offscreen/usage/administration is imported only by the Admin domain package, by Usage itself, and by the evaluation command for the databases that it makes and removes, tests included.',
      severity: 'error',
      from: {
        pathNot:
          '^(packages/(domain/admin|commerce/usage)|tools/storyteller-evaluation)/',
      },
      to: {
        path: '^packages/commerce/usage/dist/src/public/administration\\.index\\.js$',
      },
    },
  ],
  options: {
    preserveSymlinks: false,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default'],
    },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'apps/web/tsconfig.json' },
    combinedDependencies: false,
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(\\.next|\\.turbo|coverage|build)/' },
  },
};
