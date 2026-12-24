import tseslint from 'typescript-eslint';
import sonarjs from 'eslint-plugin-sonarjs';

// Structure gate rules, run by `pnpm check:structure` (scripts/repo-tools/check-structure.mjs).
// Owner-controlled: product Changes never edit this file, the thresholds or eslint-suppressions.json.
// Rules introduced later (cognitive complexity, and every rule in tools/scripts/infra) are reported
// against the target's own count by check-structure.mjs, not baselined here.
// Inherited debt is counted per file and rule in eslint-suppressions.json and may only shrink.
export default [
  {
    files: [
      'apps/*/{src,app}/**/*.{ts,tsx}',
      'packages/*/*/src/**/*.{ts,tsx}',
      'tools/**/*.{ts,mts,mjs}',
      'scripts/**/*.{ts,mjs}',
      'infra/**/*.{ts,mjs}',
    ],
    ignores: [
      '**/{node_modules,dist}/**',
      '**/*.{test,spec,integration,e2e}.{ts,tsx,mts,mjs}',
      '**/*.stories.tsx',
      '**/*.d.ts',
      '**/{test,tests,__tests__,fixtures}/**',
    ],
    languageOptions: { parser: tseslint.parser },
    plugins: { '@typescript-eslint': tseslint.plugin, sonarjs },
    // Inline eslint-disable comments cannot hide structural debt.
    linterOptions: {
      noInlineConfig: true,
      reportUnusedDisableDirectives: 'off',
    },
    rules: {
      complexity: ['error', 10],
      'max-depth': ['error', 3],
      'max-lines': ['error', 300],
      // Approximates the 60 substantive-line function budget in code-quality.md.
      'max-lines-per-function': [
        'error',
        { max: 60, skipBlankLines: true, skipComments: true },
      ],
      'max-params': ['error', 4],
      'sonarjs/cognitive-complexity': ['error', 15],
      'no-nested-ternary': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
    },
  },
  // A service holds the steps of its algorithms; the 300 above moved logic out of its owner.
  {
    files: ['apps/*/src/**/*.service.ts', 'packages/*/*/src/**/*.service.ts'],
    rules: {
      'max-lines': ['error', 500],
      // `max-params` cannot tell a constructor, which only the wiring calls, from other functions.
      'max-params': 'off',
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'MethodDefinition[kind="constructor"] > FunctionExpression[params.length>6]',
          message: "A service's constructor has at most 6 parameters.",
        },
        {
          selector:
            ':matches(FunctionDeclaration, TSDeclareFunction, TSFunctionType, ArrowFunctionExpression, :not(MethodDefinition[kind="constructor"]) > FunctionExpression)[params.length>4]',
          message: 'A function has at most 4 parameters.',
        },
      ],
    },
  },
];
