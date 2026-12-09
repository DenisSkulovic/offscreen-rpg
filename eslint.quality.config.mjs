import base from './eslint.config.mjs';

// Opt-in audit: existing debt is visible without silently refactoring the repo.
export default [
  ...base,
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      'no-nested-ternary': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      // Structural audit thresholds mirror the 300/60 review budgets in code-quality.md;
      // max-lines-per-function approximates the substantive-line budget.
      complexity: ['error', 10],
      'max-depth': ['error', 3],
      'max-lines': ['error', 300],
      'max-lines-per-function': [
        'error',
        { max: 60, skipBlankLines: true, skipComments: true },
      ],
      'max-params': ['error', 4],
    },
  },
];
