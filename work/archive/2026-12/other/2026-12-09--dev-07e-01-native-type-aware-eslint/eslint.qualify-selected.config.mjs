import { fileURLToPath } from 'node:url';
import path from 'node:path';
import base from '../../../../../../eslint.config.mjs';

/** Repository root for native TypeScript projectService (disposable qualification only). */
export const tsconfigRootDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../../../',
);

/** Five candidate type-aware rules on top of the maintained standard config. */
export default [
  ...base,
  {
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir,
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
    },
  },
];
