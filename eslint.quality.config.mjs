import tseslint from 'typescript-eslint';

// Structure gate rules, run by `pnpm check:structure` (scripts/repo-tools/check-structure.mjs).
// Owner-controlled: product Changes never edit this file, the thresholds or eslint-suppressions.json.
// Inherited debt is counted per file and rule in eslint-suppressions.json and may only shrink.
export default [
  {
    files: ['apps/*/{src,app}/**/*.{ts,tsx}', 'packages/*/*/src/**/*.{ts,tsx}'],
    ignores: [
      '**/*.{test,spec}.{ts,tsx}',
      '**/*.stories.tsx',
      '**/*.d.ts',
      '**/{test,tests,__tests__,fixtures}/**',
    ],
    languageOptions: { parser: tseslint.parser },
    plugins: { '@typescript-eslint': tseslint.plugin },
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
      'no-nested-ternary': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
    },
  },
];
