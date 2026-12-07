import { builtinModules } from 'node:module';
import js from '@eslint/js';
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
      '@offscreen/application',
      '@offscreen/application/*',
      '@offscreen/story-engine',
      '@offscreen/story-engine/*',
      '@offscreen/storyteller',
      '@offscreen/storyteller/*',
      '@offscreen/workflows',
      '@offscreen/workflows/*',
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
    [
      '@offscreen/db',
      '@offscreen/db/*',
      '@offscreen/admin',
      '@offscreen/admin/*',
    ],
    'Web must not import SQL-backed server packages.',
  ],
  [
    ['@offscreen/application', '@offscreen/application/*'],
    'Web must not import application services.',
  ],
  [
    ['@offscreen/storyteller', '@offscreen/storyteller/*'],
    'Web must not import Storyteller.',
  ],
  [
    ['@offscreen/workflows', '@offscreen/workflows/*'],
    'Web must not import Temporal workflows.',
  ],
  [
    ['@offscreen/worker', '@offscreen/worker/*'],
    'Web must not import workers.',
  ],
  [
    [
      '@offscreen/game-authority-protocol',
      '@offscreen/game-authority-protocol/*',
    ],
    'Web must not import private Game Authority protocol.',
  ],
  [
    ['**/apps/**', '**/packages/**'],
    'Use package names, not deep relative monorepo paths.',
  ],
]).concat({
  regex: '^@offscreen/authn(/db)?$',
  message: 'Web may import only @offscreen/authn/schemas from AuthN, never its server or SQL entries.',
});

const SERVER_ONLY_SPECIFIERS = [
  /^server-only$/,
  /^@\/src\/server(\/|$)/,
  /(^|\/)src\/server(\/|$)/,
  /^(\.\.?\/)+(.*\/)?server(\/|$)/,
  /^@offscreen\/(db|admin|application|storyteller|workflows|worker|game-authority-protocol|object-storage|story-engine|cache|text-versioning|models|agents|document-collections|stories|story-play|temporal-payloads)(\/|$)/,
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

const storyInterfacePaths = [
  {
    name: '@offscreen/story-interface/campaign-holds',
    message:
      'Campaign holds are server-side vocabulary; not for browser production.',
  },
  {
    name: '@offscreen/story-interface/scene-publication',
    message:
      'Scene publication helpers are server-side; not for browser production.',
  },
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
            "'use client' module must not import server-only/backend module \"{{source}}\". Pure @offscreen/game leaves and interface entrypoints stay allowed.",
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
      '**/next-env.d.ts',
    ],
  },
  js.configs.recommended,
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
    ignores: ['packages/domain/story-play/**'],
    rules: {
      // A separate rule id from the layered `no-restricted-imports` blocks, which
      // replace each other per file; this one applies to every other package.
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: banGroups([
            [
              ['@offscreen/usage/composition'],
              'Only @offscreen/story-play may import the Usage composition subpath.',
            ],
          ]),
        },
      ],
    },
  },
  {
    files: ['packages/domain/story-play/src/**/*.ts'],
    ignores: ['packages/domain/story-play/src/steps/settle.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@offscreen/usage/composition',
              importNames: ['observeAttempt'],
              message:
                'Only steps/settle.ts (transaction B) may import observeAttempt.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['packages/game/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: banGroups([
            [
              [
                '@offscreen/*',
                'node:*',
                'drizzle-orm',
                '@nestjs/*',
                '@temporalio/*',
                'better-auth',
              ],
              'Game package stays free of backend and Node imports.',
            ],
          ]),
        },
      ],
    },
  },
  {
    files: [
      'packages/domain/story-interface/src/**/*.ts',
      'packages/domain/campaign-contracts/src/**/*.ts',
    ],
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
    files: ['packages/domain/admin-interface/src/**/*.ts'],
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
    files: ['packages/lab-interface/src/**/*.ts'],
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
    files: [
      'apps/web/**/*.{ts,tsx}',
      'packages/web/authn/**/*.{ts,tsx}',
      'packages/web/design-system/**/*.{ts,tsx}',
    ],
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
    files: ['apps/web/src/**/*.{ts,tsx}'],
    ignores: webProductionIgnores,
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: webBackendPatterns, paths: storyInterfacePaths },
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
      'packages/web/authn/src/**/*.{ts,tsx}',
    ],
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
    files: [
      'apps/web/src/features/**/*.{ts,tsx}',
      'apps/web/src/shared/**/*.{ts,tsx}',
      'apps/web/src/lib/**/*.{ts,tsx}',
      'apps/web/src/stories/**/*.{ts,tsx}',
    ],
    ignores: webProductionIgnores,
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: webClientServerPatterns,
          paths: [...browserOnlyPaths, ...storyInterfacePaths],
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
    files: ['packages/workflows/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: banGroups([
            [
              [
                '@offscreen/db',
                '@offscreen/db/*',
                '@offscreen/authn',
                '@offscreen/authn/db',
                '@offscreen/admin',
                '@offscreen/admin/*',
                '@offscreen/application',
                '@offscreen/application/*',
                '@offscreen/storyteller',
                '@offscreen/storyteller/*',
                '@offscreen/worker',
                '@offscreen/worker/*',
                '@offscreen/game-authority-protocol',
                '@offscreen/game-authority-protocol/*',
                '**/apps/**',
                '**/packages/**',
              ],
              'Workflows must not import these packages.',
            ],
          ]),
        },
      ],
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
                '@offscreen/application',
                '@offscreen/application/*',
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
);
