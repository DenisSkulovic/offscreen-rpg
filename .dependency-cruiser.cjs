/**
 * dependency-cruiser configuration for `pnpm lint:deps` (MONO-D01-05).
 *
 * - The graph follows runtime edges into each dependency's emitted `dist`, so
 *   a completed `pnpm build` is required first; a missing `dist` is reported as
 *   unresolvable rather than passing silently.
 * - The Next `@/` alias is deliberately unresolvable: no `tsConfig` is set, so
 *   TypeScript `paths` cannot bypass package `exports`. Adopting `@/` needs an
 *   explicit rule change here.
 * - Every rule is severity `warn` during the D01-05 ratchet.
 */

// Shared path fragments, defined once.
const PKG = '(apps|tools)/[^/]+|packages/[^/]+/[^/]+';
const TEST_FILES = '(^|/)tests?/|\\.(test|spec|stories)\\.[cm]?[jt]sx?$';
const PRODUCTION_SOURCE = `^(${PKG})/(src|app)/`;

const RETIRED_WORKSPACES =
  'application|contracts|identity-persistence|story-persistence|story-engine|game|workflows|lab-interface|game-authority-protocol';
// Mirrors RETIRED_DB_EXPORT_SUBPATHS in scripts/repo-tools/module-graph.mjs.
const RETIRED_DB_SUBPATHS =
  'schema|terminal-auth-schema|draft-schema|generation-schema|story-schema|launch-schema|campaign-schema|storyteller-schema|admin-schema|qa-schema|outbox-schema|outbox|outbox-relay';

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-unresolvable',
      comment:
        'Every import must resolve through package `exports`: catches non-exported subpaths, deleted packages and missing builds.',
      severity: 'warn',
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: 'no-undeclared',
      comment:
        'Third-party imports must be declared in the importing package manifest (root-hoisted packages do not count).',
      severity: 'warn',
      from: {},
      to: { dependencyTypes: ['npm-no-pkg', 'npm-unknown'] },
    },
    {
      name: 'no-dev-dep-in-production',
      comment: 'Production source imports only `dependencies`.',
      severity: 'warn',
      from: { path: PRODUCTION_SOURCE, pathNot: TEST_FILES },
      to: { dependencyTypes: ['npm-dev'] },
    },
    {
      name: 'no-cross-package-relative',
      comment:
        'A relative or absolute file import must stay inside its own workspace; import another workspace by package name.',
      severity: 'warn',
      from: { path: `^(${PKG})/` },
      to: { dependencyTypes: ['local'], pathNot: '^$1/' },
    },
    {
      name: 'no-cycle',
      comment: 'No circular runtime imports.',
      severity: 'warn',
      from: {},
      to: { circular: true },
    },
    {
      name: 'no-import-app',
      comment:
        'Apps are composition roots; nothing imports another workspace\'s app. The one exception (tools/api-integration) is checked by no-import-app-api-integration.',
      severity: 'warn',
      from: { path: `^(${PKG})/`, pathNot: '^tools/api-integration/' },
      to: { path: '^apps/', pathNot: '^$1/' },
    },
    {
      name: 'no-import-app-api-integration',
      comment:
        'tools/api-integration may import only @offscreen/api exports ./app and ./config (resolved dist/src/app.js and dist/src/config/env.schema.js).',
      severity: 'warn',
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
      severity: 'warn',
      from: { path: '^(apps|packages)/' },
      to: { path: '^tools/' },
    },
    {
      name: 'retired-identity',
      comment:
        'Retired workspace names and retired @offscreen/db subpaths stay denied even if an alias returns.',
      severity: 'warn',
      from: {},
      to: {
        path: [
          `(^|/)(node_modules/)?@offscreen/(${RETIRED_WORKSPACES})(/|$)`,
          `(^|/)(node_modules/)?@offscreen/db/(${RETIRED_DB_SUBPATHS})$`,
        ],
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
