import { builtinModules } from 'node:module';
import js from '@eslint/js';
import globals from 'globals';
import ts from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import nextPlugin from '@next/eslint-plugin-next';
import queryPlugin from '@tanstack/eslint-plugin-query';

function banGroups(entries) {
  return entries.map(([group, message]) => ({
    group: Array.isArray(group) ? group : [group],
    message,
  }));
}

const interfaceLeafBackendPatterns = banGroups([
  [
    [
      '@offscreen/db',
      '@offscreen/db/*',
      '@offscreen/authn',
      '@offscreen/authn/db',
      '@offscreen/admin',
      '@offscreen/admin/*',
      '@offscreen/object-storage',
      '@offscreen/object-storage/*',
      '@offscreen/temporal-payloads',
      '@offscreen/temporal-payloads/*',
      '@offscreen/storyteller',
      '@offscreen/storyteller/*',
      '@offscreen/worker',
      '@offscreen/worker/*',
      '**/apps/**',
      '**/packages/**',
    ],
    'Domain interface packages must stay free of backend packages.',
  ],
]);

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
    files: ['packages/web/design-system/test/browser/qualify.mjs'],
    languageOptions: {
      globals: {
        document: globals.browser.document,
        getComputedStyle: globals.browser.getComputedStyle,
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
  ...ts.configs.recommended,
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
    files: ['**/*.ts', '**/*.tsx'],
    ignores: ['work/designs/**'],
    rules: {
      curly: ['error', 'all'],
    },
  },
  {
    name: 'offscreen/backend-type-aware',
    files: [
      'packages/ai/{agents,models}/src/**/*.ts',
      'packages/commerce/{entitlements,usage}/src/**/*.ts',
      'packages/domain/{admin,content-packages,stories,story-play,storyteller}/src/**/*.ts',
      'packages/foundation/{cache,db,object-storage,observability,temporal-payloads,text-versioning}/src/**/*.ts',
      'packages/platform/{authn,document-collections}/src/**/*.ts',
      'apps/{api,worker}/src/**/*.ts',
    ],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-floating-promises': [
        'error',
        { ignoreVoid: false, checkThenables: true },
      ],
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/await-thenable': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      '@typescript-eslint/only-throw-error': 'error',
      // Native strictTypeChecked / stylisticTypeChecked rules, with the presets' own options.
      '@typescript-eslint/return-await': [
        'error',
        'error-handling-correctness-only',
      ],
      '@typescript-eslint/unbound-method': 'error',
      '@typescript-eslint/no-base-to-string': 'error',
      '@typescript-eslint/prefer-promise-reject-errors': 'error',
      '@typescript-eslint/no-array-delete': 'error',
      '@typescript-eslint/no-for-in-array': 'error',
      '@typescript-eslint/no-implied-eval': 'error',
      '@typescript-eslint/no-mixed-enums': 'error',
      '@typescript-eslint/no-unsafe-unary-minus': 'error',
      '@typescript-eslint/use-unknown-in-catch-callback-variable': 'error',
      '@typescript-eslint/no-unnecessary-template-expression': 'error',
      '@typescript-eslint/no-useless-constructor': 'error',
      '@typescript-eslint/related-getter-setter-pairs': 'error',
      '@typescript-eslint/prefer-find': 'error',
      '@typescript-eslint/prefer-includes': 'error',
      '@typescript-eslint/prefer-regexp-exec': 'error',
      '@typescript-eslint/prefer-string-starts-ends-with': 'error',
      '@typescript-eslint/prefer-for-of': 'error',
      '@typescript-eslint/consistent-type-assertions': 'error',
      '@typescript-eslint/consistent-generic-constructors': 'error',
      '@typescript-eslint/no-inferrable-types': 'error',
      '@typescript-eslint/prefer-function-type': 'error',
      '@typescript-eslint/unified-signatures': 'error',
      '@typescript-eslint/class-literal-property-style': 'error',
      '@typescript-eslint/dot-notation': 'error',
      '@typescript-eslint/no-unnecessary-type-assertion': 'error',
      '@typescript-eslint/prefer-optional-chain': 'error',
      '@typescript-eslint/array-type': 'error',
      'no-nested-ternary': 'error',
      '@typescript-eslint/no-confusing-void-expression': 'error',
    },
  },
  {
    name: 'offscreen/backend-non-null-safety',
    files: [
      'packages/ai/agents/src/**/*.ts',
      'packages/commerce/{entitlements,usage}/src/**/*.ts',
      'packages/domain/{admin,content-packages,stories,storyteller}/src/**/*.ts',
      'packages/foundation/{cache,db,object-storage,observability,temporal-payloads,text-versioning}/src/**/*.ts',
      'packages/platform/authn/src/**/*.ts',
    ],
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'error',
    },
  },
  {
    name: 'offscreen/backend-nesting',
    files: [
      'apps/{api,worker}/src/**/*.ts',
      'packages/commerce/usage/src/**/*.ts',
      'packages/domain/{admin,content-packages,stories,storyteller}/src/**/*.ts',
      'packages/foundation/{cache,db,object-storage,observability,temporal-payloads,text-versioning}/src/**/*.ts',
      'packages/platform/authn/src/**/*.ts',
    ],
    rules: {
      'max-depth': ['error', 3],
    },
  },
  {
    name: 'offscreen/backend-complexity',
    files: [
      'packages/foundation/temporal-payloads/src/**/*.ts',
      'packages/platform/authn/src/**/*.ts',
    ],
    rules: {
      complexity: ['error', 10],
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
    files: ['packages/commerce/entitlements/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: interfaceLeafBackendPatterns,
        },
      ],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}', 'packages/web/*/**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': reactHooks,
      '@tanstack/query': queryPlugin,
    },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      ...queryPlugin.configs['flat/recommended'][0].rules,
      '@tanstack/query/no-rest-destructuring': 'error',
    },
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
