import { readFileSync } from 'node:fs';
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
    files: [
      'packages/web/*/src/**/*.{ts,tsx}',
      'apps/web/app/**/*.{ts,tsx}',
      'apps/web/src/**/*.{ts,tsx}',
      'packages/*/*/src/schemas.ts',
      'packages/*/*/src/schemas/**/*.ts',
      'packages/*/*/src/workflows/**/*.ts',
      'packages/*/*/src/**/*.workflow.ts',
    ],
    ignores: [...webProductionIgnores, 'apps/web/src/server/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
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
      ],
    },
  },
);
