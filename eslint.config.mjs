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
      '@offscreen/identity-persistence',
      '@offscreen/identity-persistence/*',
      '@offscreen/story-persistence',
      '@offscreen/story-persistence/*',
      '@offscreen/outbox',
      '@offscreen/outbox/*',
      '@offscreen/admin',
      '@offscreen/admin/*',
      '@offscreen/lab-support',
      '@offscreen/lab-support/*',
      '@offscreen/object-storage',
      '@offscreen/object-storage/*',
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
      '@offscreen/identity-persistence',
      '@offscreen/identity-persistence/*',
      '@offscreen/story-persistence',
      '@offscreen/story-persistence/*',
      '@offscreen/outbox',
      '@offscreen/outbox/*',
      '@offscreen/admin',
      '@offscreen/admin/*',
      '@offscreen/lab-support',
      '@offscreen/lab-support/*',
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
]);

const webClientServerPatterns = [
  ...webBackendPatterns,
  ...banGroups([
    [
      ['@/src/server/*', '@/src/server/**'],
      'Browser/feature code must not import server-only Nest readers or request cookie helpers. Use shared pure helpers or same-origin /api adapters.',
    ],
  ]),
];


const V1_PREFIX = '/api/web/v1';
const PUBLIC_API_PREFIXES = ['/api/auth'];

function staticPrefix(node) {
  if (!node) return null;
  if (node.type === 'Literal' && typeof node.value === 'string') {
    return node.value;
  }
  if (node.type === 'TemplateLiteral') return node.quasis[0].value.cooked ?? '';
  if (node.type === 'BinaryExpression' && node.operator === '+') {
    return staticPrefix(node.left);
  }
  return null;
}

function isAllowedApiPath(value) {
  const at = (prefix) =>
    value === prefix || /^[/?#]/.test(value.slice(prefix.length))
      ? value.startsWith(prefix)
      : false;
  return at(V1_PREFIX) || PUBLIC_API_PREFIXES.some(at);
}

function isProtectedUnversioned(value) {
  return (
    value === '/api' || value.startsWith('/api/') || value.startsWith('/api?')
  ) && !isAllowedApiPath(value);
}

const SERVER_ONLY_SPECIFIERS = [
  /^server-only$/,
  /^@\/src\/server(\/|$)/,
  /(^|\/)src\/server(\/|$)/,
  /^(\.\.?\/)+(.*\/)?server(\/|$)/,
  /^@offscreen\/(db|identity-persistence|story-persistence|outbox|admin|lab-support|application|storyteller|workflows|worker|game-authority-protocol|object-storage|story-engine)(\/|$)/,
  /^node:/,
];

/** Local AST guards: protected unversioned browser transport and client reachability. */
export const offscreenWebPlugin = {
  rules: {
    'no-unversioned-api': {
      meta: {
        type: 'problem',
        schema: [],
        messages: {
          unversioned:
            'Protected browser transport must use webFetch with a canonical /api/web/v1 suffix; "{{path}}" is an unversioned protected path (only /api/web/v1 and /api/auth are allowed).',
        },
      },
      create(context) {
        function check(node, arg) {
          const value = staticPrefix(arg);
          if (value !== null && isProtectedUnversioned(value)) {
            context.report({
              node,
              messageId: 'unversioned',
              data: { path: value },
            });
          }
        }
        return {
          CallExpression(node) {
            const callee = node.callee;
            const name =
              callee.type === 'Identifier'
                ? callee.name
                : callee.type === 'MemberExpression' &&
                    callee.property.type === 'Identifier' &&
                    ['globalThis', 'window', 'self'].includes(
                      callee.object.name,
                    )
                  ? callee.property.name
                  : null;
            if (name === 'fetch') check(node, node.arguments[0]);
          },
          NewExpression(node) {
            if (
              node.callee.type === 'Identifier' &&
              (node.callee.name === 'EventSource' ||
                node.callee.name === 'Request')
            ) {
              check(node, node.arguments[0]);
            }
          },
        };
      },
    },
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
            if (SERVER_ONLY_SPECIFIERS.some((re) => re.test(source))) {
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
      '**/.next/**',
      '**/next-env.d.ts',
      'apps/web/src/test/lint-fixtures/**',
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
    files: ['packages/domain/story-interface/src/**/*.ts'],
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
    files: ['packages/platform/identity-interface/src/**/*.ts'],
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
    files: ['packages/commerce/usage-policy/src/**/*.ts'],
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
    files: ['packages/foundation/cache/src/read-cache.ts'],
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
    files: ['apps/web/src/**/*.{ts,tsx}'],
    ignores: [
      '**/*.test.{ts,tsx}',
      '**/*.stories.{ts,tsx}',
      'apps/web/src/test/**',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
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
          ],
        },
      ],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': reactHooks,
      '@next/next': nextPlugin,
      '@tanstack/query': queryPlugin,
    },
    settings: {
      next: {
        rootDir: 'apps/web',
      },
    },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs['core-web-vitals'].rules,
      ...queryPlugin.configs['flat/recommended'][0].rules,
      '@tanstack/query/no-rest-destructuring': 'error',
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
    ],
    ignores: ['apps/web/src/test/lint-fixtures/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: webClientServerPatterns,
          paths: [
            {
              name: 'server-only',
              message: 'Do not import server-only into the browser graph.',
            },
          ],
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
      'offscreen-web/no-unversioned-api': 'error',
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
                '@offscreen/identity-persistence',
                '@offscreen/identity-persistence/*',
                '@offscreen/story-persistence',
                '@offscreen/story-persistence/*',
                '@offscreen/outbox',
                '@offscreen/outbox/*',
                '@offscreen/admin',
                '@offscreen/admin/*',
                '@offscreen/lab-support',
                '@offscreen/lab-support/*',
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
                '@offscreen/db',
                '@offscreen/db/*',
                '@offscreen/identity-persistence',
                '@offscreen/identity-persistence/*',
                '@offscreen/story-persistence',
                '@offscreen/story-persistence/*',
                '@offscreen/outbox',
                '@offscreen/outbox/*',
                '@offscreen/admin',
                '@offscreen/admin/*',
                '@offscreen/lab-support',
                '@offscreen/lab-support/*',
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
