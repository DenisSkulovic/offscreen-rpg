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
    ['@offscreen/db', '@offscreen/db/*'],
    'Web must not import SQL-backed server packages.',
  ],
  [
    ['@offscreen/application', '@offscreen/application/*'],
    'Web must not import application services.',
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
  /^@offscreen\/(db|application|workflows|worker|game-authority-protocol|object-storage|story-engine|cache|text-versioning|models|agents|temporal-payloads)(\/|$)/,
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
            '\'use client\' module must not import server-only/backend module "{{source}}". Pure @offscreen/game leaves and interface entrypoints stay allowed.',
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
    files: [
      'apps/web/**/*.{ts,tsx}',
      'packages/web/admin/**/*.{ts,tsx}',
      'packages/web/authn/**/*.{ts,tsx}',
      'packages/web/design-system/**/*.{ts,tsx}',
      'packages/web/stories/**/*.{ts,tsx}',
      'packages/web/story-play/**/*.{ts,tsx}',
      'packages/web/library/**/*.{ts,tsx}',
      'packages/web/story-workbench/**/*.{ts,tsx}',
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
      'packages/web/admin/src/**/*.{ts,tsx}',
      'packages/web/authn/src/**/*.{ts,tsx}',
      'packages/web/stories/src/**/*.{ts,tsx}',
      'packages/web/story-play/src/**/*.{ts,tsx}',
      'packages/web/library/src/**/*.{ts,tsx}',
      'packages/web/story-workbench/src/**/*.{ts,tsx}',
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
