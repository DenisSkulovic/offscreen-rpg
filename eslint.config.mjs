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
import playwright from 'eslint-plugin-playwright';
import tailwind from 'eslint-plugin-better-tailwindcss';
import { getDefaultSelectors } from 'eslint-plugin-better-tailwindcss/defaults';
import testingLibrary from 'eslint-plugin-testing-library';
import jestDom from 'eslint-plugin-jest-dom';
import { builtinRules } from 'eslint/use-at-your-own-risk';
import eslintComments from '@eslint-community/eslint-plugin-eslint-comments/configs';
import serverForm from './eslint.server.config.mjs';

const TYPESCRIPT = ['**/*.{ts,tsx,mts,cts}'];
const JAVASCRIPT = ['**/*.{js,mjs,cjs}'];
// Code that runs in Node inside the web paths: server loaders, end-to-end tests and tool configuration.
const WEB_NODE = [
  'apps/web/src/server/**/*.{ts,tsx}',
  'packages/web/*/src/server/**/*.{ts,tsx}',
  'apps/web/e2e/**/*.{ts,mts}',
  'apps/web/*.ts',
  'packages/web/*/*.ts',
  // Route handlers, server configuration, test servers and Storybook's Node configuration.
  'apps/web/app/**/route.ts',
  'apps/web/src/config/**/*.ts',
  'packages/web/*/test/server.ts',
  'packages/web/*/.storybook/main.ts',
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
// `x as unknown as T` and `x as never` tell the compiler nothing it can check. Narrow with a guard
// or a validator, or give the dependency the narrow type the code uses.
const NO_DOUBLE_ASSERTION = {
  selector:
    "TSAsExpression[typeAnnotation.type='TSNeverKeyword'], TSAsExpression[expression.type='TSAsExpression'][expression.typeAnnotation.type=/^TS(Unknown|Any|Never)Keyword$/]",
  message:
    'A double assertion (`as unknown as T`) or `as never` bypasses the type checker. Validate or narrow the value, or type the dependency (code quality: the compiler is a correctness boundary).',
};
const NO_SETTLE_ATTEMPT = {
  selector:
    "MemberExpression[object.property.name='settlement'][property.name='settleAttempt']",
  message:
    'Only CallBudgetService or ImageJobService settles an attempt: call one of them.',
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
// Web conventions decided by syntax. They run as further instances of the core rule, because a later
// `no-restricted-syntax` replaces an earlier one: `offscreen-web/restricted-syntax` in every web file,
// `feature-syntax` outside the design system, and `file-kind-syntax` by the place of the file.
const NO_SERVER_ACTION = {
  selector: "ExpressionStatement[directive='use server']",
  message:
    'Web has no Server Actions: the browser sends a command to the API (stack web: route files).',
};
const NO_RAW_HTML = {
  selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
  message:
    'Render text as text, or Markdown through @offscreen/document-viewer (web interface: untrusted content).',
};
const NO_SECOND_COMMAND_STATE = {
  selector:
    ':matches(ImportSpecifier[imported.name=/^use(ActionState|FormStatus|Optimistic)$/], MemberExpression[property.name=/^use(ActionState|FormStatus|Optimistic)$/])',
  message:
    'A command goes to the API through useMutation, which owns pending and error (stack web: state).',
};
const NO_SUSPENSE_QUERY = {
  selector: 'ImportSpecifier[imported.name=/^useSuspense.*Quer(y|ies)$/]',
  message: 'Client reads use useQuery with explicit states (stack web: state).',
};
const NO_NEXT_IMAGE = ['next/image', 'next/legacy/image'].map((name) => ({
  name,
  message:
    'Web serves no image optimizer: use img with width and height (WEB-64).',
}));
const NO_REMOTE_FONT = {
  name: 'next/font/google',
  message: 'Fonts come through next/font/local (web interface: performance).',
};
const NO_MARKDOWN_RENDERER = {
  name: 'react-markdown',
  message:
    '@offscreen/document-viewer is the only Markdown renderer (web interface: untrusted content).',
};

// Production code of the web host and packages. The design system owns what a feature may not write.
const WEB_PRODUCTION = [
  'apps/web/{app,src}/**/*.{ts,tsx}',
  'packages/web/*/src/**/*.{ts,tsx}',
];
const WEB_TESTS = [
  '**/*.spec.{ts,tsx}',
  'packages/web/*/src/testing/**',
  'apps/web/src/test/**',
];
const DESIGN_SYSTEM = 'packages/web/design-system/**';

// What the browser offers and one shared part owns.
const OWNED_GLOBALS = [
  ...['fetch', 'XMLHttpRequest', 'EventSource', 'WebSocket'].map((name) => ({
    name,
    message:
      'Every request goes through @offscreen/web-http (web data: transport).',
  })),
  ...['confirm', 'alert', 'prompt'].map((name) => ({
    name,
    message:
      'Ask in a dialog of the design system; before leaving, use its useLeaveWarning (web interface).',
  })),
];
const FEATURE_SYNTAX = [
  {
    selector: 'Literal[value=/^(before)?unload$/]',
    message:
      'Warn before leaving with useLeaveWarning of the design system; use pagehide, never unload (web interface: the browser).',
  },
  {
    selector:
      'JSXOpeningElement[name.name=/^(button|input|textarea|select|label|dialog|menu)$/]',
    message:
      'A control comes from @offscreen/design-system (web interface: using the design system).',
  },
  {
    selector:
      "JSXOpeningElement[name.name='form']:not(:has(> JSXAttribute[name.name='noValidate']))",
    message:
      'A form has noValidate and shows its own errors (web interface: forms).',
  },
  {
    selector:
      "JSXOpeningElement[name.name='Button'] > JSXAttribute[name.name='render'] JSXOpeningElement[name.name=/^(a|.*Link)$/]",
    message:
      'A change of address is a link: use ButtonLink (web interface: using the design system).',
  },
  {
    selector:
      "MemberExpression[property.name=/^toLocale(Date|Time)?String$/], MemberExpression[object.name='Intl'][property.name='DateTimeFormat']",
    message:
      'Show an instant through LocalTime, and format a number with Intl.NumberFormat (web interface: dates and numbers).',
  },
  {
    selector:
      "MemberExpression[property.name=/^(title|detail)$/]:matches([object.name='problem'], [object.property.name='problem'])",
    message:
      'Decide by the code of a problem, with our own wording (web data: refusals).',
  },
  {
    selector:
      "ImportDeclaration[source.value='react'] > ImportSpecifier[imported.name=/^(memo|useMemo|useCallback)$/]",
    message:
      'Do not memoize by hand; an exception states its reason (stack web: state).',
  },
  {
    selector:
      "VariableDeclarator[id.name=/^[A-Z].*[a-z]/][init.type='ArrowFunctionExpression']",
    message: 'A component is a function declaration (stack web: components).',
  },
  {
    selector:
      "FunctionDeclaration[id.name=/^[A-Z]/] > ObjectPattern > TSTypeAnnotation > TSTypeReference[typeName.name='Readonly']",
    message: 'Props are written without Readonly (stack web: components).',
  },
];

// What a file may hold, by its place in a feature package.
const ONLY_IN_HOOKS = [
  {
    selector:
      "ImportSpecifier[imported.name=/^(use(Layout|Insertion)?Effect|useMutation)$/], MemberExpression[object.name='React'][property.name=/^use(Layout|Insertion)?Effect$/]",
    message:
      'An effect or a command lives in hooks/use-<name>.ts (stack web: web package shape).',
  },
  {
    selector:
      ':matches(FunctionDeclaration, VariableDeclarator)[id.name=/^use[A-Z]/]',
    message: 'A hook lives in hooks/ (stack web: web package shape).',
  },
];
const TOPIC_WITHOUT_REACT = {
  selector:
    'ImportDeclaration[source.value=/^(react|react-dom|next)(\\u002F|$)/]',
  message:
    'A plain module uses neither React nor Next (stack web: web package shape).',
};
const ONLY_EXPORTS = {
  selector:
    "Program > :not(ExportNamedDeclaration[source], ImportDeclaration[source.value='server-only'])",
  message: 'index.ts holds only exports (stack web: web package shape).',
};
const SERVER_ONLY = {
  selector:
    "Program:not(:has(> ImportDeclaration[source.value='server-only']))",
  message: "A server file starts with import 'server-only' (stack web).",
};
const HOST_BY_ALIAS = {
  selector:
    ':matches(ImportDeclaration, ExportNamedDeclaration)[source.value=/^(\\.\\.\\u002F)+src\\u002F/]',
  message: 'A route file imports its host through @/ (stack web: route files).',
};
const PAGE_PROPS = {
  selector: 'TSPropertySignature[key.name=/^(params|searchParams)$/]',
  message: "Type a page with PageProps<'/route'> (stack web: route files).",
};
const NO_RESET = {
  selector: "Identifier[name='reset']",
  message:
    'reset() only draws the failed answer again; use retry() (stack web: route files).',
};
const NO_QUERY_FN_CALL = {
  selector: "CallExpression[callee.property.name='queryFn']",
  message:
    'Test a read through a QueryClient, never by its queryFn (stack web: testing).',
};

// Classes that are right in Tailwind and refused in a feature. A pattern sees one class with its variants.
const FEATURE_CLASSES = [
  {
    pattern: '^(?:.*:)?-?z-.+$',
    message: 'Features set no layer (web interface: styling).',
  },
  {
    pattern: String.raw`^(?:.*:)?-?(?!grid-(?:cols|rows)-)[a-z-]+-\[(?![^\]]*\d[dls]?v[hw])[^\]]*\](?:/.+)?!?$`,
    message:
      'Brackets are for grid templates and viewport sizes; use a token (web interface: styling).',
  },
  {
    pattern:
      '^(?:.*:)?-?(?:[mp][lr]-.+|(?:border|rounded)-[lr](?:-.+)?|text-(?:left|right))$',
    message:
      'Name the side by the direction of the text: ms-, pe-, border-e, text-start (web interface: styling).',
  },
];

/** Where class names stand: the plugin's defaults, our merge function and our constants. */
const CLASS_NAMES = {
  'better-tailwindcss': {
    // Tailwind and the theme are dependencies of the host, wherever lint is started.
    cwd: path.join(import.meta.dirname, 'apps/web'),
    entryPoint: path.join(import.meta.dirname, 'apps/web/app/globals.css'),
    selectors: [
      ...getDefaultSelectors(),
      {
        kind: 'attribute',
        name: '^.*ClassName$',
        match: [{ type: 'strings' }],
      },
      {
        kind: 'callee',
        name: '^mergeClassName$',
        match: [{ type: 'strings' }],
      },
      {
        kind: 'variable',
        name: '^.*(ClassName|_CLASS)$',
        match: [{ type: 'strings' }],
      },
    ],
  },
};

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
    '.agents/**',
    '.dependency-cruiser.cjs',
  ].map((pattern) => path.join(import.meta.dirname, pattern)),
];

// code-quality (D) identifiers. Acronyms as words (`userId`, `ApiClient`), so strict formats.
// A trailing underscore is never a name. Entries with `types` need type information.
const NAMING = [
  { selector: 'default', format: ['strictCamelCase'] },
  // Unused parameters are `_` or `_name`. The unused-variable rule ignores that prefix.
  {
    selector: 'parameter',
    format: ['strictCamelCase'],
    leadingUnderscore: 'allow',
  },
  // Imported names belong to their module.
  { selector: 'import', format: null },
  // SCREAMING_SNAKE only for module-level immutable constants.
  {
    selector: 'variable',
    modifiers: ['const', 'global'],
    format: ['strictCamelCase', 'UPPER_CASE'],
    leadingUnderscore: 'allow',
  },
  // React components are PascalCase: function declarations, and variables or parameters holding a function.
  { selector: 'function', format: ['strictCamelCase', 'StrictPascalCase'] },
  // A variable may hold a class or a component (`EsmFileNotFoundError`, `APIError`).
  // A one-letter name may not. The filter is only PascalCase-shaped names: a filter is the
  // highest priority, so it must not also match `story_id` or the destructured exemption never runs.
  {
    selector: 'variable',
    filter: { regex: '^[A-Z].*[a-z]', match: true },
    format: ['PascalCase'],
  },
  // An unused binding may be `_` or `_omitted`. A used `_name` is still an unused-vars error.
  {
    selector: 'variable',
    format: ['strictCamelCase'],
    leadingUnderscore: 'allow',
  },
  {
    selector: ['variable', 'parameter'],
    types: ['function'],
    format: ['strictCamelCase', 'StrictPascalCase'],
    leadingUnderscore: 'allow',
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
  // A key or method keeps the spelling of the field it copies: camelCase for a name
  // we invent, SCREAMING_SNAKE for an environment name, snake_case for a database
  // column or JSON field, and the provider's own caps (`baseURL`, `Body`,
  // `FileNotFoundError`). Allowed here because the linter cannot tell a copied
  // key from an invented one. A declared variable stays camelCase.
  {
    selector: [
      'objectLiteralProperty',
      'typeProperty',
      'objectLiteralMethod',
      'typeMethod',
    ],
    format: [
      'strictCamelCase',
      'camelCase',
      'StrictPascalCase',
      'PascalCase',
      'UPPER_CASE',
      'snake_case',
    ],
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
// Storybook CSF exports are PascalCase (`Default`, `Disabled`).
const STORY_EXPORT_NAMING = {
  selector: 'variable',
  modifiers: ['exported'],
  format: ['strictCamelCase', 'StrictPascalCase', 'PascalCase', 'UPPER_CASE'],
};
// Files executed as programs, plus the three process hosts. A library is not in this list.
const PROGRAMS = [
  'scripts/**',
  'infra/**',
  'tools/**/scripts/**',
  'tools/**/cli.{mjs,cjs,ts}',
  'tools/**/runner/cli.mjs',
  'apps/worker/src/main.ts',
  'apps/api/src/host/process-end.client.ts',
  'apps/web/instrumentation-node.ts',
  '.cursor/hooks/**',
  'packages/domain/content-packages/scripts/**',
];

// Specifiers a `'use client'` module must not import (direct static imports; dependency-cruiser owns the package graph).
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

const webProductionIgnores = [
  '**/*.test.{ts,tsx}',
  '**/*.stories.{ts,tsx}',
  'apps/web/src/test/**',
];

/** Local AST guard: client-directive reachability (direct static imports only). */
export const offscreenWebPlugin = {
  rules: {
    'restricted-syntax': builtinRules.get('no-restricted-syntax'),
    'feature-syntax': builtinRules.get('no-restricted-syntax'),
    'file-kind-syntax': builtinRules.get('no-restricted-syntax'),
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
      '**/dist.next*/**',
      '**/build/**',
      // The schema check's scratch history, written while lint may run beside it.
      '**/.check-schema-*/**',
      '**/.next/**',
      '**/storybook-static/**',
      // The generated report of `pnpm test:e2e:coverage`.
      'coverage/**',
      '**/next-env.d.ts',
      // Throwaway design prototypes.
      'work/**/prototypes/**',
      // Archived work is a record of what happened, not code the product still runs.
      // MONO-06 decides whether work records get a check-only project.
      'work/archive/**',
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
  // engines.node is Node 24. APIs still marked experimental in that range
  // (zlib zstd, module.register, module.registerHooks, EventSource) are
  // selected product surfaces, not unsupported builtins.
  ...nodePlugin.configs['flat/mixed-esm-and-cjs'].map((config) => ({
    ...config,
    rules: {
      ...config.rules,
      'n/no-unsupported-features/node-builtins': [
        'error',
        { allowExperimental: true },
      ],
    },
  })),
  {
    ...nodePlugin.configs['flat/recommended-module'],
    files: NODE_TYPESCRIPT,
    rules: {
      ...nodePlugin.configs['flat/recommended-module'].rules,
      'n/no-unsupported-features/node-builtins': [
        'error',
        { allowExperimental: true },
      ],
    },
  },
  { settings: { node: { version: nodeVersion } } },
  {
    // The TypeScript compiler owns import resolution and deprecation for TypeScript (@typescript-eslint/no-deprecated).
    files: TYPESCRIPT,
    rules: {
      'n/no-missing-import': 'off',
      'n/no-deprecated-api': 'off',
      // NestJS modules are decorated classes (static register() included); the decorator is the framework contract.
      '@typescript-eslint/no-extraneous-class': [
        'error',
        { allowWithDecorator: true },
      ],
      // module.register loads a hook module by specifier. registerHooks only
      // accepts in-process sync hooks, so it cannot replace this for OTel's ESM hook.
      '@typescript-eslint/no-deprecated': [
        'error',
        {
          allow: [
            { from: 'package', name: 'register', package: 'node:module' },
          ],
        },
      ],
    },
  },
  // End-to-end cases: the bans of the end-to-end testing standard, checked.
  {
    files: ['apps/web/e2e/**/*.ts'],
    plugins: { playwright },
    rules: {
      // The preset only warns about most of them; here each is an error.
      ...Object.fromEntries(
        Object.entries(playwright.configs['flat/recommended'].rules).map(
          ([rule, level]) => [rule, level === 'off' ? level : 'error'],
        ),
      ),
      'playwright/no-raw-locators': 'error',
      'playwright/no-slowed-test': 'error',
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
    // Rules the React presets leave off.
    files: BROWSER,
    ignores: WEB_NODE,
    rules: {
      'react-hooks/no-deriving-state-in-effects': 'error',
      '@eslint-react/no-duplicate-key': 'error',
      '@eslint-react/no-implicit-key': 'error',
      '@eslint-react/no-implicit-ref': 'error',
    },
  },
  // Inline exceptions name their rule and reason, and are reported when they suppress nothing.
  eslintComments.recommended,
  {
    linterOptions: {
      reportUnusedDisableDirectives: 'error',
      reportUnusedInlineConfigs: 'error',
    },
    rules: {
      // `_` and `_name` mark an unused binding. A used `_name` is still an error.
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
          destructuredArrayIgnorePattern: '^_',
          reportUsedIgnorePattern: true,
        },
      ],
      '@eslint-community/eslint-comments/require-description': 'error',
      // ESLint's reportUnusedDisableDirectives owns unused directives, `eslint-enable` included.
      '@eslint-community/eslint-comments/no-unused-enable': 'off',
      // Only a disable with its reason: a comment that configures rules would pass by the list below.
      '@eslint-community/eslint-comments/no-use': [
        'error',
        {
          allow: [
            'eslint-disable',
            'eslint-disable-line',
            'eslint-disable-next-line',
            'eslint-enable',
          ],
        },
      ],
      // Correctness-boundary rules cannot be silenced in source. A finding of that
      // kind is fixed in the code or decided in this configuration.
      '@eslint-community/eslint-comments/no-restricted-disable': [
        'error',
        '@typescript-eslint/no-explicit-any',
        '@typescript-eslint/no-non-null-assertion',
        '@typescript-eslint/no-unsafe-*',
        '@typescript-eslint/ban-ts-comment',
        '@typescript-eslint/no-deprecated',
        // A value the effect must see without restarting goes in useEffectEvent (stack web).
        'react-hooks/exhaustive-deps',
        'n/no-unsupported-features/*',
        // The form of server code: a wrong message is corrected in eslint.server.config.mjs.
        'offscreen-server/*',
        'sql/*',
        'vitest/*',
      ],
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
    files: FRAMEWORK_DEFAULT_EXPORTS,
    rules: { 'import-x/no-default-export': 'off' },
  },
  {
    files: TYPESCRIPT,
    rules: {
      '@typescript-eslint/naming-convention': ['error', ...NAMING],
      'no-restricted-syntax': ['error', NO_ENUM, NO_DOUBLE_ASSERTION],
      // An assertion may widen (`as Base`) or follow a check TypeScript can see; it may not claim
      // a narrower type than the value has. Validate, narrow with a guard, or fix the type.
      '@typescript-eslint/no-unsafe-type-assertion': 'error',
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
    files: ['**/*.stories.ts', '**/*.stories.tsx'],
    rules: {
      '@typescript-eslint/naming-convention': [
        'error',
        ...NAMING,
        STORY_EXPORT_NAMING,
      ],
    },
  },
  {
    files: PROGRAMS,
    rules: {
      'n/hashbang': 'off',
      'n/no-process-exit': 'off',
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
    rules: {
      'no-restricted-syntax': [
        'error',
        NO_ENUM,
        NO_DOUBLE_ASSERTION,
        NO_EXPORT_ALL,
      ],
    },
  },
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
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
    // Two services own a settlement: the call budget and the image job.
    files: ['packages/ai/model-execution/src/**/*.ts'],
    ignores: [
      ...ENTRY_POINTS,
      'packages/ai/model-execution/src/calls/budget/call-budget.service.ts',
      'packages/ai/model-execution/src/images/image-job.service.ts',
      '**/*.spec.ts',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        NO_ENUM,
        NO_DOUBLE_ASSERTION,
        NO_SETTLE_ATTEMPT,
      ],
    },
  },
  {
    ...queryPlugin.configs['flat/recommended-strict'][0],
    files: BROWSER,
    ignores: WEB_NODE,
  },
  {
    files: BROWSER,
    plugins: {
      '@next/next': nextPlugin,
    },
    settings: {
      next: {
        rootDir: path.join(import.meta.dirname, 'apps/web'),
      },
    },
    rules: {
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs['core-web-vitals'].rules,
      // It recommends next/image, which Web does not use (WEB-64).
      '@next/next/no-img-element': 'off',
    },
  },
  {
    files: BROWSER,
    ignores: [
      '**/*.test.{ts,tsx}',
      '**/*.stories.{ts,tsx}',
      'apps/web/src/test/**',
      'apps/web/src/server/**',
      'packages/web/*/src/server/**',
    ],
    plugins: { 'offscreen-web': offscreenWebPlugin },
    rules: {
      'offscreen-web/no-client-server-reach': 'error',
    },
  },
  {
    name: 'offscreen/web-conventions',
    files: BROWSER,
    plugins: { 'offscreen-web': offscreenWebPlugin },
    rules: {
      'offscreen-web/restricted-syntax': [
        'error',
        NO_SERVER_ACTION,
        NO_RAW_HTML,
        NO_SECOND_COMMAND_STATE,
        NO_SUSPENSE_QUERY,
      ],
      'no-restricted-imports': [
        'error',
        { paths: [...NO_NEXT_IMAGE, NO_REMOTE_FONT, NO_MARKDOWN_RENDERER] },
      ],
    },
  },
  {
    files: ['packages/web/document-viewer/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: [...NO_NEXT_IMAGE, NO_REMOTE_FONT] },
      ],
    },
  },
  {
    name: 'offscreen/feature-conventions',
    files: WEB_PRODUCTION,
    ignores: [...WEB_TESTS, DESIGN_SYSTEM],
    rules: { 'offscreen-web/feature-syntax': ['error', ...FEATURE_SYNTAX] },
  },
  {
    files: WEB_PRODUCTION,
    ignores: [
      ...WEB_TESTS,
      'packages/web/http/src/**',
      'packages/web/design-system/src/hooks/use-leave-warning.ts',
    ],
    rules: {
      'no-restricted-globals': ['error', ...OWNED_GLOBALS],
      'no-restricted-properties': [
        'error',
        ...OWNED_GLOBALS.flatMap(({ name, message }) =>
          ['window', 'globalThis', 'self'].map((object) => ({
            object,
            property: name,
            message,
          })),
        ),
      ],
    },
  },
  // Each file has one kind, so of the blocks from here to the specs at most the last match counts.
  {
    name: 'offscreen/file-kinds',
    files: ['packages/web/*/src/**/*.{ts,tsx}'],
    ignores: [...WEB_TESTS, DESIGN_SYSTEM, 'packages/web/*/src/hooks/**'],
    rules: { 'offscreen-web/file-kind-syntax': ['error', ...ONLY_IN_HOOKS] },
  },
  {
    files: ['packages/web/*/src/*.ts'],
    ignores: [...WEB_TESTS, DESIGN_SYSTEM],
    rules: {
      'offscreen-web/file-kind-syntax': [
        'error',
        ...ONLY_IN_HOOKS,
        TOPIC_WITHOUT_REACT,
      ],
    },
  },
  {
    files: ['{apps/web,packages/web/*}/src/server/**/*.ts'],
    ignores: WEB_TESTS,
    rules: { 'offscreen-web/file-kind-syntax': ['error', SERVER_ONLY] },
  },
  {
    files: ['packages/web/*/src/{,server/}index.ts'],
    rules: { 'offscreen-web/file-kind-syntax': ['error', ONLY_EXPORTS] },
  },
  {
    files: ['apps/web/app/**/*.{ts,tsx}'],
    ignores: WEB_TESTS,
    rules: { 'offscreen-web/file-kind-syntax': ['error', HOST_BY_ALIAS] },
  },
  {
    files: ['apps/web/app/**/{page,layout}.tsx'],
    rules: {
      'offscreen-web/file-kind-syntax': ['error', HOST_BY_ALIAS, PAGE_PROPS],
    },
  },
  {
    files: ['apps/web/app/**/{error,global-error}.tsx'],
    rules: {
      'offscreen-web/file-kind-syntax': ['error', HOST_BY_ALIAS, NO_RESET],
    },
  },
  {
    files: ['{apps/web,packages/web/*}/{app,src}/**/*.spec.{ts,tsx}'],
    rules: { 'offscreen-web/file-kind-syntax': ['error', NO_QUERY_FN_CALL] },
  },
  {
    // Class names, judged against the host's real theme. Prettier owns their order and wrapping.
    name: 'offscreen/tailwind',
    files: BROWSER,
    ignores: ['**/*.spec.{ts,tsx}'],
    plugins: { 'better-tailwindcss': tailwind },
    settings: CLASS_NAMES,
    rules: {
      'better-tailwindcss/no-conflicting-classes': 'error',
      'better-tailwindcss/no-duplicate-classes': 'error',
      'better-tailwindcss/no-deprecated-classes': 'error',
      'better-tailwindcss/enforce-canonical-classes': 'error',
      // `cn-*` marks an element for the shared stylesheet and has no utility of its own.
      'better-tailwindcss/no-unknown-classes': ['error', { ignore: ['^cn-'] }],
    },
  },
  {
    name: 'offscreen/feature-classes',
    files: WEB_PRODUCTION,
    ignores: [...WEB_TESTS, DESIGN_SYSTEM],
    rules: {
      'better-tailwindcss/no-restricted-classes': [
        'error',
        { restrict: FEATURE_CLASSES },
      ],
    },
  },
  {
    // Component tests: the mistakes that make a case pass without proving anything.
    name: 'offscreen/component-tests',
    files: [
      'apps/web/{app,src}/**/*.spec.{ts,tsx}',
      'packages/web/*/src/**/*.spec.{ts,tsx}',
    ],
    plugins: { 'testing-library': testingLibrary, 'jest-dom': jestDom },
    rules: {
      ...testingLibrary.configs['flat/react'].rules,
      ...jestDom.configs['flat/recommended'].rules,
      'testing-library/prefer-user-event': 'error',
      // It takes the queries of a `within(...)` region, which our specs name, for those of `render`.
      'testing-library/prefer-screen-queries': 'off',
      // Its fix accepts part of a text and ignores spacing where the case asked for the exact text.
      'jest-dom/prefer-to-have-text-content': 'off',
      // It asks for `toHaveValue` on a separator, which has none.
      'jest-dom/prefer-to-have-value': 'off',
      // Naming only.
      'testing-library/render-result-naming-convention': 'off',
      // Most of what they refuse here checks what no role or text expresses: a slot, an attribute
      // of a parent, the order of parts. Review judges the rest.
      'testing-library/no-container': 'off',
      'testing-library/no-node-access': 'off',
    },
  },
  {
    name: 'offscreen/no-computed-imports',
    files: COMPUTED_IMPORT_ROOTS,
    ignores: [...webProductionIgnores, 'apps/web/src/server/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        NO_ENUM,
        NO_DOUBLE_ASSERTION,
        ...NO_COMPUTED_IMPORT,
      ],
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
        NO_DOUBLE_ASSERTION,
        NO_EXPORT_ALL,
        ...NO_COMPUTED_IMPORT,
      ],
    },
  },
  ...serverForm,
);
