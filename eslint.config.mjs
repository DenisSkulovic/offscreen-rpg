import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { builtinModules } from 'node:module';
import js from '@eslint/js';
import globals from 'globals';
import ts from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import eslintReact from '@eslint-react/eslint-plugin';
import jsxA11y from 'eslint-plugin-jsx-a11y-x';
import nodePlugin from 'eslint-plugin-n';
import nextPlugin from '@next/eslint-plugin-next';
import queryPlugin from '@tanstack/eslint-plugin-query';
import unicorn from 'eslint-plugin-unicorn';
import importX from 'eslint-plugin-import-x';
import eslintComments from '@eslint-community/eslint-plugin-eslint-comments/configs';

const TYPESCRIPT = ['**/*.{ts,tsx,mts,cts}'];
const JAVASCRIPT = ['**/*.{js,mjs,cjs}'];
// Code that runs in Node inside the web paths: server loaders, end-to-end tests and tool configuration.
const WEB_NODE = [
  'apps/web/src/server/**/*.{ts,tsx}',
  'packages/web/*/src/server/**/*.{ts,tsx}',
  'apps/web/e2e/**/*.{ts,mts}',
  'apps/web/*.ts',
  'packages/web/*/*.ts',
];
const BROWSER = ['apps/web/**/*.{ts,tsx}', 'packages/web/*/**/*.{ts,tsx}'];
const NODE_TYPESCRIPT = [
  'apps/{api,worker}/**/*.{ts,mts,cts}',
  'packages/{ai,commerce,domain,foundation,platform}/*/**/*.{ts,mts,cts}',
  'tools/*/**/*.{ts,mts,cts}',
  'infra/**/*.{ts,mts,cts}',
  ...WEB_NODE,
];

/** The supported Node range has one owner: the root manifest's engines field. */
const nodeVersion = JSON.parse(
  readFileSync(new URL('package.json', import.meta.url), 'utf8'),
).engines.node;

/** Rules two plugins both enforce get one owner; the copy named here is off. */
const DUPLICATE_RULES = {
  // React's own hooks preset owns hooks and compiler checks.
  '@eslint-react/rules-of-hooks': 'off',
  '@eslint-react/exhaustive-deps': 'off',
  '@eslint-react/static-components': 'off',
  '@eslint-react/no-nested-component-definitions': 'off',
  '@eslint-react/use-memo': 'off',
  '@eslint-react/set-state-in-effect': 'off',
  '@eslint-react/set-state-in-render': 'off',
  '@eslint-react/error-boundaries': 'off',
  '@eslint-react/purity': 'off',
  '@eslint-react/unsupported-syntax': 'off',
};

// Code quality conventions enforced by syntax: unions over `enum`, curated entry points.
const NO_ENUM = {
  selector: 'TSEnumDeclaration',
  message:
    'Use a string-literal union or an `as const` object, not `enum` (code quality: unions over enum).',
};
const NO_EXPORT_ALL = {
  selector: 'ExportAllDeclaration',
  message:
    'An entry point exports named members explicitly, never `export *` (code quality: exports).',
};
const NO_COMPUTED_IMPORT = [
  {
    selector: "ImportExpression[source.type!='Literal']",
    message:
      'Computed dynamic import() is refused here; use a literal specifier (monorepo design section 4.4).',
  },
  {
    selector:
      "CallExpression[callee.name='require'][arguments.0.type!='Literal']",
    message:
      'Computed require() is refused here; use a literal specifier (monorepo design section 4.4).',
  },
];
// Package entry points: the source files each workspace's `exports` names (`dist/` maps back to `src/`).
function exportTargets(value) {
  if (typeof value === 'string') return [value];
  return value ? Object.values(value).flatMap(exportTargets) : [];
}
const ENTRY_POINTS = [
  ...new Set(
    globSync(
      [
        'apps/*/package.json',
        'packages/*/*/package.json',
        'tools/*/package.json',
      ],
      {
        cwd: import.meta.dirname,
      },
    ).flatMap((manifest) => {
      const workspace = path.dirname(manifest);
      const { exports } = JSON.parse(
        readFileSync(path.join(import.meta.dirname, manifest), 'utf8'),
      );
      return exportTargets(exports)
        .filter(
          (target) =>
            /\.(c|m)?(js|ts)x?$/.test(target) && !target.endsWith('.d.ts'),
        )
        .flatMap((target) => {
          const files = globSync(
            path.posix.join(
              workspace,
              target
                .replace(/^\.\/dist\/(src\/)?/, 'src/')
                .replace(/\.(c|m)?(js|ts)x?$/, '.{ts,tsx,mts,cts,js,mjs,cjs}'),
            ),
            { cwd: import.meta.dirname },
          );
          if (files.length === 0)
            throw new Error(`${manifest}: export ${target} has no source file`);
          return files;
        });
    }),
  ),
];
const COMPUTED_IMPORT_ROOTS = [
  'packages/web/*/src/**/*.{ts,tsx}',
  'apps/web/app/**/*.{ts,tsx}',
  'apps/web/src/**/*.{ts,tsx}',
  'packages/*/*/src/schemas.ts',
  'packages/*/*/src/schemas/**/*.ts',
  'packages/*/*/src/workflows/**/*.ts',
  'packages/*/*/src/**/*.workflow.ts',
];

// Files whose default export a framework or tool requires (code quality: exports).
const NEXT_ROUTE_HANDLERS = ['apps/web/app/**/route.ts'];
const FRAMEWORK_DEFAULT_EXPORTS = [
  'apps/web/app/**/{page,layout,template,loading,error,global-error,not-found,default,forbidden,unauthorized,opengraph-image,twitter-image,icon,apple-icon,sitemap,robots,manifest}{,.dev}.{ts,tsx}',
  '**/*.config.{ts,mts,cts,mjs,cjs}',
  '**/.storybook/*.ts',
  '**/*.stories.tsx',
  '**/global-{setup,teardown}.ts',
];

// Dependencies only development code may use: tests, fixtures, stories, tool configuration and repository scripts.
const DEVELOPMENT_CODE = [
  '**/test/**',
  '**/tests/**',
  '**/*.{test,spec}.{ts,tsx,mts,mjs,cjs}',
  '**/e2e/**',
  '**/*.stories.tsx',
  '**/.storybook/**',
  '**/*.config.{ts,mts,cts,mjs,cjs}',
  '**/global-{setup,teardown}.ts',
  // Repository-root paths, absolute so a workspace run reads them the same as a root run.
  ...[
    'scripts/**',
    'infra/**',
    'work/**',
    '.cursor/**',
    '.dependency-cruiser.cjs',
  ].map((pattern) => path.join(import.meta.dirname, pattern)),
];

// code-quality (D) identifiers. Acronyms as words (`userId`, `ApiClient`), so strict formats;
// no leading or trailing underscores. Entries with `types` need type information.
const NAMING = [
  { selector: 'default', format: ['strictCamelCase'] },
  // Imported names belong to their module.
  { selector: 'import', format: null },
  // SCREAMING_SNAKE only for module-level immutable constants.
  {
    selector: 'variable',
    modifiers: ['const', 'global'],
    format: ['strictCamelCase', 'UPPER_CASE'],
  },
  // React components are PascalCase: function declarations, and variables or parameters holding a function.
  { selector: 'function', format: ['strictCamelCase', 'StrictPascalCase'] },
  {
    selector: ['variable', 'parameter'],
    types: ['function'],
    format: ['strictCamelCase', 'StrictPascalCase'],
  },
  // Destructured names are the names of the object they are read from, at module level too.
  {
    selector: ['variable', 'parameter'],
    modifiers: ['destructured'],
    format: null,
  },
  {
    selector: 'variable',
    modifiers: ['destructured', 'const', 'global'],
    format: null,
  },
  { selector: 'typeLike', format: ['StrictPascalCase'] },
  // No `I` or `T` prefixes on types; generics may be `T` or `TItem`.
  {
    selector: ['interface', 'typeAlias', 'class'],
    format: ['StrictPascalCase'],
    custom: { regex: '^[IT][A-Z]', match: false },
  },
  // Generics are one capital (`T`, `K`) or PascalCase, optionally `T`-prefixed (`TItem`); acronyms as words (`TUrl`, not `TURL`).
  {
    selector: 'typeParameter',
    format: null,
    custom: { regex: '^(?:[A-Z]|T?(?:[A-Z][a-z0-9]+)+)$', match: true },
  },
  // Environment names are SCREAMING_SNAKE, and they are keys in schemas and process environments.
  {
    selector: ['objectLiteralProperty', 'typeProperty'],
    format: ['strictCamelCase', 'UPPER_CASE'],
  },
  // A key that needs quotes is not an identifier.
  {
    selector: [
      'classProperty',
      'objectLiteralProperty',
      'typeProperty',
      'classMethod',
      'objectLiteralMethod',
      'typeMethod',
      'accessor',
    ],
    modifiers: ['requiresQuotes'],
    format: null,
  },
];
// Next route handlers are named by their HTTP method.
const ROUTE_HANDLER_NAMING = {
  selector: 'function',
  modifiers: ['exported'],
  filter: { regex: '^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)$', match: true },
  format: null,
};

function banGroups(entries) {
  return entries.map(([group, message]) => ({
    group: Array.isArray(group) ? group : [group],
    message,
  }));
}

const webBackendPatterns = banGroups([
  [
    ['@offscreen/db', '@offscreen/db/*'],
    'Web must not import SQL-backed server packages.',
  ],
  [
    [
      '@offscreen/storyteller',
      '@offscreen/storyteller/*',
      '!@offscreen/storyteller/schemas',
    ],
    'Web may import only @offscreen/storyteller/schemas from Storyteller.',
  ],
  [
    ['@offscreen/worker', '@offscreen/worker/*'],
    'Web must not import workers.',
  ],
  [
    ['**/apps/**', '**/packages/**'],
    'Use package names, not deep relative monorepo paths.',
  ],
]).concat(
  {
    regex: '^@offscreen/admin(?!/schemas$)(/|$)',
    message: 'Web may import only @offscreen/admin/schemas from Admin.',
  },
  {
    regex: '^@offscreen/authn(/db)?$',
    message:
      'Web may import only @offscreen/authn/schemas from AuthN, never its server or SQL entries.',
  },
);

const SERVER_ONLY_SPECIFIERS = [
  /^server-only$/,
  /^@\/src\/server(\/|$)/,
  /(^|\/)src\/server(\/|$)/,
  /^(\.\.?\/)+(.*\/)?server(\/|$)/,
  /^@offscreen\/(db|worker|object-storage|cache|text-versioning|models|agents|temporal-payloads)(\/|$)/,
  // Admin, Stories, Storyteller, Story Play and Collections publish browser-safe shapes at `./schemas`; nothing else.
  /^@offscreen\/(admin|stories|storyteller|story-play|document-collections)(?!\/schemas$)(\/|$)/,
  /^@offscreen\/authn(\/db)?$/,
  /^node:/,
];

/** Bare Node builtin specifiers (`fs`, `fs/promises`); `node:`-prefixed ones are covered by the regex above. */
const bareBuiltins = new Set(
  builtinModules.filter((name) => !name.startsWith('node:')),
);

const SERVER_ONLY_MESSAGE =
  'Browser code must not import server-only, backend or Node modules.';

/** Same direct-import deny set for the native rule and the app AST guard. */
const serverOnlyPatterns = SERVER_ONLY_SPECIFIERS.map((re) => ({
  regex: re.source,
  caseSensitive: true,
  message: SERVER_ONLY_MESSAGE,
}));

const browserOnlyPaths = [
  {
    name: 'server-only',
    message: 'Do not import server-only into the browser graph.',
  },
  ...[...bareBuiltins].map((name) => ({
    name,
    message: SERVER_ONLY_MESSAGE,
  })),
];

const webProductionIgnores = [
  '**/*.test.{ts,tsx}',
  '**/*.stories.{ts,tsx}',
  'apps/web/src/test/**',
];

const webClientServerPatterns = [
  ...webBackendPatterns,
  ...banGroups([
    [
      ['@/src/server/*', '@/src/server/**'],
      'Browser/feature code must not import server-only Nest readers or request cookie helpers. Use shared pure helpers or same-origin /api adapters.',
    ],
  ]),
  ...serverOnlyPatterns,
];

/** Local AST guard: client-directive reachability (direct static imports only). */
export const offscreenWebPlugin = {
  rules: {
    'no-client-server-reach': {
      meta: {
        type: 'problem',
        schema: [],
        messages: {
          server:
            '\'use client\' module must not import server-only/backend module "{{source}}".',
        },
      },
      create(context) {
        let isClient = false;
        return {
          Program(node) {
            isClient = node.body.some(
              (st) =>
                st.type === 'ExpressionStatement' &&
                st.directive === 'use client',
            );
          },
          ImportDeclaration(node) {
            if (!isClient) return;
            const source = String(node.source.value);
            if (
              SERVER_ONLY_SPECIFIERS.some((re) => re.test(source)) ||
              bareBuiltins.has(source)
            ) {
              context.report({ node, messageId: 'server', data: { source } });
            }
          },
        };
      },
    },
  },
};

export default ts.config(
  {
    ignores: [
      '**/dist/**',
      '**/build/**',
      '**/.next/**',
      '**/storybook-static/**',
      '**/next-env.d.ts',
      // Throwaway design prototypes.
      'work/**/prototypes/**',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.mjs'],
    languageOptions: {
      globals: {
        ...globals.nodeBuiltin,
      },
    },
  },
  {
    files: ['**/*.cjs'],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
  // typescript-eslint's strictest published presets: with type information for TypeScript,
  // syntax-only for JavaScript (engineering environment: strict checking).
  ...ts.configs.strictTypeChecked,
  ...ts.configs.stylisticTypeChecked,
  { files: JAVASCRIPT, ...ts.configs.disableTypeChecked },
  // Node: every script and all server TypeScript.
  ...nodePlugin.configs['flat/mixed-esm-and-cjs'],
  {
    ...nodePlugin.configs['flat/recommended-module'],
    files: NODE_TYPESCRIPT,
  },
  { settings: { node: { version: nodeVersion } } },
  {
    // The TypeScript compiler owns import resolution and deprecation for TypeScript (@typescript-eslint/no-deprecated).
    files: TYPESCRIPT,
    rules: {
      'n/no-missing-import': 'off',
      'n/no-deprecated-api': 'off',
    },
  },
  // Browser code: React and accessibility at their strictest, React's own hooks rules.
  {
    ...eslintReact.configs['strict-type-checked'],
    files: BROWSER,
    ignores: WEB_NODE,
  },
  { ...jsxA11y.configs.strict, files: BROWSER, ignores: WEB_NODE },
  {
    ...reactHooks.configs.flat['recommended-latest'],
    files: BROWSER,
    ignores: WEB_NODE,
  },
  { files: BROWSER, rules: DUPLICATE_RULES },
  // Inline exceptions name their rule and reason, and are reported when they suppress nothing.
  eslintComments.recommended,
  {
    linterOptions: {
      reportUnusedDisableDirectives: 'error',
      reportUnusedInlineConfigs: 'error',
    },
    rules: {
      '@eslint-community/eslint-comments/require-description': 'error',
      // ESLint's reportUnusedDisableDirectives owns unused directives, `eslint-enable` included.
      '@eslint-community/eslint-comments/no-unused-enable': 'off',
    },
  },
  {
    // Code quality conventions a tool decides: file names, exports, imports and declared dependencies.
    name: 'offscreen/conventions',
    plugins: { unicorn, 'import-x': importX },
    rules: {
      'unicorn/filename-case': [
        'error',
        // Dotfile names (`.dependency-cruiser.cjs`) are fixed by their tools.
        // Next dynamic segments (`[storyId]`) name their route parameter, a camelCase member.
        {
          case: 'kebabCase',
          ignore: [
            String.raw`^\.`,
            String.raw`^\[{1,2}(\.{3})?[a-z][a-zA-Z0-9]*\]{1,2}$`,
          ],
        },
      ],
      'import-x/no-default-export': 'error',
      'import-x/no-duplicates': 'error',
      'import-x/no-extraneous-dependencies': [
        'error',
        {
          devDependencies: DEVELOPMENT_CODE,
          optionalDependencies: false,
          includeTypes: true,
        },
      ],
      // import-x owns declared dependencies: it also refuses a devDependency in production code.
      'n/no-extraneous-import': 'off',
      'n/no-extraneous-require': 'off',
    },
  },
  {
    // Archived work items are filed as `<yyyy-mm-dd>--<slug>/` (work/archive/README.md).
    files: ['work/archive/**'],
    rules: { 'unicorn/filename-case': 'off' },
  },
  {
    files: FRAMEWORK_DEFAULT_EXPORTS,
    rules: { 'import-x/no-default-export': 'off' },
  },
  {
    files: TYPESCRIPT,
    rules: {
      '@typescript-eslint/naming-convention': ['error', ...NAMING],
      'no-restricted-syntax': ['error', NO_ENUM],
    },
  },
  {
    files: NEXT_ROUTE_HANDLERS,
    rules: {
      '@typescript-eslint/naming-convention': [
        'error',
        ...NAMING,
        ROUTE_HANDLER_NAMING,
      ],
    },
  },
  {
    // JavaScript has no type information: the same convention without the `types` entries.
    files: JAVASCRIPT,
    rules: {
      '@typescript-eslint/naming-convention': [
        'error',
        ...NAMING.filter((option) => !('types' in option)),
      ],
    },
  },
  {
    files: ENTRY_POINTS,
    rules: { 'no-restricted-syntax': ['error', NO_ENUM, NO_EXPORT_ALL] },
  },
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      'no-restricted-imports': [
        'error',
        {
          patterns: banGroups([
            [
              ['**/apps/**', '**/packages/**'],
              'Use package names, not deep relative monorepo paths.',
            ],
          ]),
        },
      ],
    },
  },
  {
    files: TYPESCRIPT,
    rules: {
      curly: ['error', 'all'],
      'no-nested-ternary': 'error',
    },
  },
  {
    // Every TypeScript file is linted with type information (engineering environment: strict checking).
    name: 'offscreen/type-aware',
    files: TYPESCRIPT,
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-floating-promises': [
        'error',
        {
          ignoreVoid: false,
          checkThenables: true,
          // node:test awaits the promises its own test(), it() and describe() return.
          allowForKnownSafeCalls: [
            {
              from: 'package',
              package: 'node:test',
              name: ['test', 'it', 'describe', 'suite'],
            },
          ],
        },
      ],
      // Project conventions the presets leave off: exhaustive unions (code quality: unions over enum).
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
    },
  },
  {
    files: ['**/*.ts', '**/*.tsx'],
    ignores: [
      'packages/domain/story-play/**',
      'packages/commerce/usage/**',
      'packages/domain/admin/**',
    ],
    rules: {
      // A separate rule id from the layered `no-restricted-imports` blocks, which
      // replace each other per file; this one applies to every other package.
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: banGroups([
            [
              ['@offscreen/usage/composition'],
              'Only @offscreen/story-play and Usage may import the Usage composition subpath.',
            ],
            [
              ['@offscreen/usage/administration'],
              'Only @offscreen/admin and Usage may import the Usage administration subpath.',
            ],
          ]),
        },
      ],
    },
  },
  {
    files: ['packages/domain/admin/**/*.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: banGroups([
            [
              ['@offscreen/usage/composition'],
              'Only @offscreen/story-play and Usage may import the Usage composition subpath.',
            ],
          ]),
        },
      ],
    },
  },
  {
    files: ['packages/domain/story-play/src/**/*.ts'],
    ignores: ['packages/domain/story-play/src/writing/steps/settle.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@offscreen/usage/composition',
              importNames: ['observeAttempt'],
              message:
                'Only writing/steps/settle.ts (transaction B) may import observeAttempt.',
            },
          ],
        },
      ],
    },
  },
  {
    // Type imports too: dependency-cruiser's domain-no-nestjs sees runtime edges only.
    files: ['packages/domain/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: banGroups([
            [
              ['**/apps/**', '**/packages/**'],
              'Use package names, not deep relative monorepo paths.',
            ],
            [['@nestjs/*'], 'Domain packages stay framework-free.'],
          ]),
        },
      ],
    },
  },
  {
    ...queryPlugin.configs['flat/recommended-strict'][0],
    files: BROWSER,
    ignores: WEB_NODE,
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    plugins: {
      '@next/next': nextPlugin,
    },
    settings: {
      next: {
        rootDir: 'apps/web',
      },
    },
    rules: {
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs['core-web-vitals'].rules,
      'no-restricted-imports': [
        'error',
        {
          patterns: webBackendPatterns,
        },
      ],
    },
  },
  {
    files: [
      'apps/web/src/features/**/*.{ts,tsx}',
      'apps/web/src/shared/**/*.{ts,tsx}',
      'apps/web/src/lib/**/*.{ts,tsx}',
      'apps/web/src/test/**/*.{ts,tsx}',
      'apps/web/src/stories/**/*.{ts,tsx}',
      'packages/web/*/src/**/*.{ts,tsx}',
    ],
    // Server loaders are the one part of a web package outside the browser graph.
    ignores: ['packages/web/*/src/server/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: webClientServerPatterns,
          paths: browserOnlyPaths,
        },
      ],
    },
  },
  {
    // Neutral leaf: no capability schema, Next, auth or app imports (direct static imports only).
    files: ['packages/web/design-system/src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...webClientServerPatterns,
            {
              regex: '^(?:@offscreen/|@/|next(?:/|$)|better-auth(?:/|$))',
              caseSensitive: true,
              message:
                'The design system is a neutral leaf: no workspace, app, Next or auth imports.',
            },
          ],
          paths: browserOnlyPaths,
        },
      ],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    ignores: [
      '**/*.test.{ts,tsx}',
      '**/*.stories.{ts,tsx}',
      'apps/web/src/test/**',
      'apps/web/src/server/**',
    ],
    plugins: { 'offscreen-web': offscreenWebPlugin },
    rules: {
      'offscreen-web/no-client-server-reach': 'error',
    },
  },
  {
    files: ['packages/domain/storyteller/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: banGroups([
            [
              [
                '@offscreen/authn',
                '@offscreen/authn/db',
                '@offscreen/admin',
                '@offscreen/admin/*',
                '@nestjs/*',
                '@temporalio/*',
                '**/apps/**',
                '**/packages/**',
              ],
              'Storyteller must not import these packages.',
            ],
          ]),
        },
      ],
    },
  },
  {
    name: 'offscreen/no-computed-imports',
    files: COMPUTED_IMPORT_ROOTS,
    ignores: [...webProductionIgnores, 'apps/web/src/server/**'],
    rules: {
      'no-restricted-syntax': ['error', NO_ENUM, ...NO_COMPUTED_IMPORT],
    },
  },
  {
    // Entry points among the computed-import roots keep all three checks.
    files: ENTRY_POINTS.filter((file) =>
      COMPUTED_IMPORT_ROOTS.some((root) => path.matchesGlob(file, root)),
    ),
    ignores: [...webProductionIgnores, 'apps/web/src/server/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        NO_ENUM,
        NO_EXPORT_ALL,
        ...NO_COMPUTED_IMPORT,
      ],
    },
  },
);
