import ts from 'typescript-eslint';
import base from '../../../../../../eslint.config.mjs';
import { tsconfigRootDir } from './eslint.qualify-selected.config.mjs';

/** Preset audit: same projectService mechanism, strict + stylistic type-checked presets. */
export default [
  ...base,
  ...ts.configs.strictTypeChecked,
  ...ts.configs.stylisticTypeChecked,
  {
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir,
      },
    },
  },
];
