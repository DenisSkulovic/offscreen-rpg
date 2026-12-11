# ESLint capability inventory (read-only)

Generated: 2026-12-09T01:04:59.562Z

## Installed toolchain

| Package                         | Version  |
| ------------------------------- | -------- |
| `eslint`                        | v10.10.0 |
| `@eslint/js`                    | 10.0.1   |
| `typescript-eslint`             | 8.70.0   |
| `eslint-plugin-react-hooks`     | 7.0.1    |
| `@next/eslint-plugin-next`      | 16.3.5   |
| `@tanstack/eslint-plugin-query` | 5.91.2   |

## Effective configuration by representative file

Command: `pnpm exec eslint --print-config <path>` (repository `eslint.config.mjs`).

### apps/api

File: `apps/api/src/main.ts`

Enabled rules: **73** errors, **0** warnings (73 total non-off).

**error** (73):

- `@typescript-eslint/ban-ts-comment`
- `@typescript-eslint/consistent-type-imports`
- `@typescript-eslint/no-array-constructor`
- `@typescript-eslint/no-duplicate-enum-values`
- `@typescript-eslint/no-empty-object-type`
- `@typescript-eslint/no-explicit-any`
- `@typescript-eslint/no-extra-non-null-assertion`
- `@typescript-eslint/no-misused-new`
- `@typescript-eslint/no-namespace`
- `@typescript-eslint/no-non-null-asserted-optional-chain`
- `@typescript-eslint/no-require-imports`
- `@typescript-eslint/no-restricted-imports`
- `@typescript-eslint/no-this-alias`
- `@typescript-eslint/no-unnecessary-type-constraint`
- `@typescript-eslint/no-unsafe-declaration-merging`
- `@typescript-eslint/no-unsafe-function-type`
- `@typescript-eslint/no-unused-expressions`
- `@typescript-eslint/no-unused-vars`
- `@typescript-eslint/no-wrapper-object-types`
- `@typescript-eslint/prefer-as-const`
- `@typescript-eslint/prefer-namespace-keyword`
- `@typescript-eslint/triple-slash-reference`
- `curly`
- `for-direction`
- `no-async-promise-executor`
- `no-case-declarations`
- `no-compare-neg-zero`
- `no-cond-assign`
- `no-constant-binary-expression`
- `no-constant-condition`
- `no-control-regex`
- `no-debugger`
- `no-delete-var`
- `no-dupe-else-if`
- `no-duplicate-case`
- `no-empty`
- `no-empty-character-class`
- `no-empty-pattern`
- `no-empty-static-block`
- `no-ex-assign`
- `no-extra-boolean-cast`
- `no-fallthrough`
- `no-global-assign`
- `no-invalid-regexp`
- `no-irregular-whitespace`
- `no-loss-of-precision`
- `no-misleading-character-class`
- `no-nonoctal-decimal-escape`
- `no-octal`
- `no-prototype-builtins`
- `no-regex-spaces`
- `no-restricted-imports`
- `no-self-assign`
- `no-shadow-restricted-names`
- `no-sparse-arrays`
- `no-unassigned-vars`
- `no-unexpected-multiline`
- `no-unsafe-finally`
- `no-unsafe-optional-chaining`
- `no-unused-labels`
- `no-unused-private-class-members`
- `no-useless-assignment`
- `no-useless-backreference`
- `no-useless-catch`
- `no-useless-escape`
- `no-var`
- `prefer-const`
- `prefer-rest-params`
- `prefer-spread`
- `preserve-caught-error`
- `require-yield`
- `use-isnan`
- `valid-typeof`

**warn** (0):

### apps/worker

File: `apps/worker/src/main.ts`

Enabled rules: **73** errors, **0** warnings (73 total non-off).

**error** (73):

- `@typescript-eslint/ban-ts-comment`
- `@typescript-eslint/consistent-type-imports`
- `@typescript-eslint/no-array-constructor`
- `@typescript-eslint/no-duplicate-enum-values`
- `@typescript-eslint/no-empty-object-type`
- `@typescript-eslint/no-explicit-any`
- `@typescript-eslint/no-extra-non-null-assertion`
- `@typescript-eslint/no-misused-new`
- `@typescript-eslint/no-namespace`
- `@typescript-eslint/no-non-null-asserted-optional-chain`
- `@typescript-eslint/no-require-imports`
- `@typescript-eslint/no-restricted-imports`
- `@typescript-eslint/no-this-alias`
- `@typescript-eslint/no-unnecessary-type-constraint`
- `@typescript-eslint/no-unsafe-declaration-merging`
- `@typescript-eslint/no-unsafe-function-type`
- `@typescript-eslint/no-unused-expressions`
- `@typescript-eslint/no-unused-vars`
- `@typescript-eslint/no-wrapper-object-types`
- `@typescript-eslint/prefer-as-const`
- `@typescript-eslint/prefer-namespace-keyword`
- `@typescript-eslint/triple-slash-reference`
- `curly`
- `for-direction`
- `no-async-promise-executor`
- `no-case-declarations`
- `no-compare-neg-zero`
- `no-cond-assign`
- `no-constant-binary-expression`
- `no-constant-condition`
- `no-control-regex`
- `no-debugger`
- `no-delete-var`
- `no-dupe-else-if`
- `no-duplicate-case`
- `no-empty`
- `no-empty-character-class`
- `no-empty-pattern`
- `no-empty-static-block`
- `no-ex-assign`
- `no-extra-boolean-cast`
- `no-fallthrough`
- `no-global-assign`
- `no-invalid-regexp`
- `no-irregular-whitespace`
- `no-loss-of-precision`
- `no-misleading-character-class`
- `no-nonoctal-decimal-escape`
- `no-octal`
- `no-prototype-builtins`
- `no-regex-spaces`
- `no-restricted-imports`
- `no-self-assign`
- `no-shadow-restricted-names`
- `no-sparse-arrays`
- `no-unassigned-vars`
- `no-unexpected-multiline`
- `no-unsafe-finally`
- `no-unsafe-optional-chaining`
- `no-unused-labels`
- `no-unused-private-class-members`
- `no-useless-assignment`
- `no-useless-backreference`
- `no-useless-catch`
- `no-useless-escape`
- `no-var`
- `prefer-const`
- `prefer-rest-params`
- `prefer-spread`
- `preserve-caught-error`
- `require-yield`
- `use-isnan`
- `valid-typeof`

**warn** (0):

### packages/domain/story-play

File: `packages/domain/story-play/src/commands/decision.ts`

Enabled rules: **73** errors, **0** warnings (73 total non-off).

**error** (73):

- `@typescript-eslint/ban-ts-comment`
- `@typescript-eslint/consistent-type-imports`
- `@typescript-eslint/no-array-constructor`
- `@typescript-eslint/no-duplicate-enum-values`
- `@typescript-eslint/no-empty-object-type`
- `@typescript-eslint/no-explicit-any`
- `@typescript-eslint/no-extra-non-null-assertion`
- `@typescript-eslint/no-misused-new`
- `@typescript-eslint/no-namespace`
- `@typescript-eslint/no-non-null-asserted-optional-chain`
- `@typescript-eslint/no-require-imports`
- `@typescript-eslint/no-restricted-imports`
- `@typescript-eslint/no-this-alias`
- `@typescript-eslint/no-unnecessary-type-constraint`
- `@typescript-eslint/no-unsafe-declaration-merging`
- `@typescript-eslint/no-unsafe-function-type`
- `@typescript-eslint/no-unused-expressions`
- `@typescript-eslint/no-unused-vars`
- `@typescript-eslint/no-wrapper-object-types`
- `@typescript-eslint/prefer-as-const`
- `@typescript-eslint/prefer-namespace-keyword`
- `@typescript-eslint/triple-slash-reference`
- `curly`
- `for-direction`
- `no-async-promise-executor`
- `no-case-declarations`
- `no-compare-neg-zero`
- `no-cond-assign`
- `no-constant-binary-expression`
- `no-constant-condition`
- `no-control-regex`
- `no-debugger`
- `no-delete-var`
- `no-dupe-else-if`
- `no-duplicate-case`
- `no-empty`
- `no-empty-character-class`
- `no-empty-pattern`
- `no-empty-static-block`
- `no-ex-assign`
- `no-extra-boolean-cast`
- `no-fallthrough`
- `no-global-assign`
- `no-invalid-regexp`
- `no-irregular-whitespace`
- `no-loss-of-precision`
- `no-misleading-character-class`
- `no-nonoctal-decimal-escape`
- `no-octal`
- `no-prototype-builtins`
- `no-regex-spaces`
- `no-restricted-imports`
- `no-self-assign`
- `no-shadow-restricted-names`
- `no-sparse-arrays`
- `no-unassigned-vars`
- `no-unexpected-multiline`
- `no-unsafe-finally`
- `no-unsafe-optional-chaining`
- `no-unused-labels`
- `no-unused-private-class-members`
- `no-useless-assignment`
- `no-useless-backreference`
- `no-useless-catch`
- `no-useless-escape`
- `no-var`
- `prefer-const`
- `prefer-rest-params`
- `prefer-spread`
- `preserve-caught-error`
- `require-yield`
- `use-isnan`
- `valid-typeof`

**warn** (0):

### packages/ai/models

File: `packages/ai/models/src/execution/step-invoker.ts`

Enabled rules: **73** errors, **0** warnings (73 total non-off).

**error** (73):

- `@typescript-eslint/ban-ts-comment`
- `@typescript-eslint/consistent-type-imports`
- `@typescript-eslint/no-array-constructor`
- `@typescript-eslint/no-duplicate-enum-values`
- `@typescript-eslint/no-empty-object-type`
- `@typescript-eslint/no-explicit-any`
- `@typescript-eslint/no-extra-non-null-assertion`
- `@typescript-eslint/no-misused-new`
- `@typescript-eslint/no-namespace`
- `@typescript-eslint/no-non-null-asserted-optional-chain`
- `@typescript-eslint/no-require-imports`
- `@typescript-eslint/no-restricted-imports`
- `@typescript-eslint/no-this-alias`
- `@typescript-eslint/no-unnecessary-type-constraint`
- `@typescript-eslint/no-unsafe-declaration-merging`
- `@typescript-eslint/no-unsafe-function-type`
- `@typescript-eslint/no-unused-expressions`
- `@typescript-eslint/no-unused-vars`
- `@typescript-eslint/no-wrapper-object-types`
- `@typescript-eslint/prefer-as-const`
- `@typescript-eslint/prefer-namespace-keyword`
- `@typescript-eslint/triple-slash-reference`
- `curly`
- `for-direction`
- `no-async-promise-executor`
- `no-case-declarations`
- `no-compare-neg-zero`
- `no-cond-assign`
- `no-constant-binary-expression`
- `no-constant-condition`
- `no-control-regex`
- `no-debugger`
- `no-delete-var`
- `no-dupe-else-if`
- `no-duplicate-case`
- `no-empty`
- `no-empty-character-class`
- `no-empty-pattern`
- `no-empty-static-block`
- `no-ex-assign`
- `no-extra-boolean-cast`
- `no-fallthrough`
- `no-global-assign`
- `no-invalid-regexp`
- `no-irregular-whitespace`
- `no-loss-of-precision`
- `no-misleading-character-class`
- `no-nonoctal-decimal-escape`
- `no-octal`
- `no-prototype-builtins`
- `no-regex-spaces`
- `no-restricted-imports`
- `no-self-assign`
- `no-shadow-restricted-names`
- `no-sparse-arrays`
- `no-unassigned-vars`
- `no-unexpected-multiline`
- `no-unsafe-finally`
- `no-unsafe-optional-chaining`
- `no-unused-labels`
- `no-unused-private-class-members`
- `no-useless-assignment`
- `no-useless-backreference`
- `no-useless-catch`
- `no-useless-escape`
- `no-var`
- `prefer-const`
- `prefer-rest-params`
- `prefer-spread`
- `preserve-caught-error`
- `require-yield`
- `use-isnan`
- `valid-typeof`

**warn** (0):

### packages/commerce/usage

File: `packages/commerce/usage/src/budgets.ts`

Enabled rules: **72** errors, **0** warnings (72 total non-off).

**error** (72):

- `@typescript-eslint/ban-ts-comment`
- `@typescript-eslint/consistent-type-imports`
- `@typescript-eslint/no-array-constructor`
- `@typescript-eslint/no-duplicate-enum-values`
- `@typescript-eslint/no-empty-object-type`
- `@typescript-eslint/no-explicit-any`
- `@typescript-eslint/no-extra-non-null-assertion`
- `@typescript-eslint/no-misused-new`
- `@typescript-eslint/no-namespace`
- `@typescript-eslint/no-non-null-asserted-optional-chain`
- `@typescript-eslint/no-require-imports`
- `@typescript-eslint/no-this-alias`
- `@typescript-eslint/no-unnecessary-type-constraint`
- `@typescript-eslint/no-unsafe-declaration-merging`
- `@typescript-eslint/no-unsafe-function-type`
- `@typescript-eslint/no-unused-expressions`
- `@typescript-eslint/no-unused-vars`
- `@typescript-eslint/no-wrapper-object-types`
- `@typescript-eslint/prefer-as-const`
- `@typescript-eslint/prefer-namespace-keyword`
- `@typescript-eslint/triple-slash-reference`
- `curly`
- `for-direction`
- `no-async-promise-executor`
- `no-case-declarations`
- `no-compare-neg-zero`
- `no-cond-assign`
- `no-constant-binary-expression`
- `no-constant-condition`
- `no-control-regex`
- `no-debugger`
- `no-delete-var`
- `no-dupe-else-if`
- `no-duplicate-case`
- `no-empty`
- `no-empty-character-class`
- `no-empty-pattern`
- `no-empty-static-block`
- `no-ex-assign`
- `no-extra-boolean-cast`
- `no-fallthrough`
- `no-global-assign`
- `no-invalid-regexp`
- `no-irregular-whitespace`
- `no-loss-of-precision`
- `no-misleading-character-class`
- `no-nonoctal-decimal-escape`
- `no-octal`
- `no-prototype-builtins`
- `no-regex-spaces`
- `no-restricted-imports`
- `no-self-assign`
- `no-shadow-restricted-names`
- `no-sparse-arrays`
- `no-unassigned-vars`
- `no-unexpected-multiline`
- `no-unsafe-finally`
- `no-unsafe-optional-chaining`
- `no-unused-labels`
- `no-unused-private-class-members`
- `no-useless-assignment`
- `no-useless-backreference`
- `no-useless-catch`
- `no-useless-escape`
- `no-var`
- `prefer-const`
- `prefer-rest-params`
- `prefer-spread`
- `preserve-caught-error`
- `require-yield`
- `use-isnan`
- `valid-typeof`

**warn** (0):

### apps/web

File: `apps/web/app/page.tsx`

Enabled rules: **92** errors, **14** warnings (106 total non-off).

**error** (92):

- `@next/next/inline-script-id`
- `@next/next/no-assign-module-variable`
- `@next/next/no-document-import-in-page`
- `@next/next/no-duplicate-head`
- `@next/next/no-head-import-in-document`
- `@next/next/no-html-link-for-pages`
- `@next/next/no-script-component-in-head`
- `@next/next/no-sync-scripts`
- `@tanstack/query/exhaustive-deps`
- `@tanstack/query/infinite-query-property-order`
- `@tanstack/query/mutation-property-order`
- `@tanstack/query/no-rest-destructuring`
- `@tanstack/query/no-unstable-deps`
- `@tanstack/query/no-void-query-fn`
- `@tanstack/query/stable-query-client`
- `@typescript-eslint/ban-ts-comment`
- `@typescript-eslint/consistent-type-imports`
- `@typescript-eslint/no-array-constructor`
- `@typescript-eslint/no-duplicate-enum-values`
- `@typescript-eslint/no-empty-object-type`
- `@typescript-eslint/no-explicit-any`
- `@typescript-eslint/no-extra-non-null-assertion`
- `@typescript-eslint/no-misused-new`
- `@typescript-eslint/no-namespace`
- `@typescript-eslint/no-non-null-asserted-optional-chain`
- `@typescript-eslint/no-require-imports`
- `@typescript-eslint/no-restricted-imports`
- `@typescript-eslint/no-this-alias`
- `@typescript-eslint/no-unnecessary-type-constraint`
- `@typescript-eslint/no-unsafe-declaration-merging`
- `@typescript-eslint/no-unsafe-function-type`
- `@typescript-eslint/no-unused-expressions`
- `@typescript-eslint/no-unused-vars`
- `@typescript-eslint/no-wrapper-object-types`
- `@typescript-eslint/prefer-as-const`
- `@typescript-eslint/prefer-namespace-keyword`
- `@typescript-eslint/triple-slash-reference`
- `curly`
- `for-direction`
- `no-async-promise-executor`
- `no-case-declarations`
- `no-compare-neg-zero`
- `no-cond-assign`
- `no-constant-binary-expression`
- `no-constant-condition`
- `no-control-regex`
- `no-debugger`
- `no-delete-var`
- `no-dupe-else-if`
- `no-duplicate-case`
- `no-empty`
- `no-empty-character-class`
- `no-empty-pattern`
- `no-empty-static-block`
- `no-ex-assign`
- `no-extra-boolean-cast`
- `no-fallthrough`
- `no-global-assign`
- `no-invalid-regexp`
- `no-irregular-whitespace`
- `no-loss-of-precision`
- `no-misleading-character-class`
- `no-nonoctal-decimal-escape`
- `no-octal`
- `no-prototype-builtins`
- `no-regex-spaces`
- `no-restricted-imports`
- `no-restricted-syntax`
- `no-self-assign`
- `no-shadow-restricted-names`
- `no-sparse-arrays`
- `no-unassigned-vars`
- `no-unexpected-multiline`
- `no-unsafe-finally`
- `no-unsafe-optional-chaining`
- `no-unused-labels`
- `no-unused-private-class-members`
- `no-useless-assignment`
- `no-useless-backreference`
- `no-useless-catch`
- `no-useless-escape`
- `no-var`
- `offscreen-web/no-client-server-reach`
- `prefer-const`
- `prefer-rest-params`
- `prefer-spread`
- `preserve-caught-error`
- `react-hooks/exhaustive-deps`
- `react-hooks/rules-of-hooks`
- `require-yield`
- `use-isnan`
- `valid-typeof`

**warn** (14):

- `@next/next/google-font-display`
- `@next/next/google-font-preconnect`
- `@next/next/next-script-for-ga`
- `@next/next/no-async-client-component`
- `@next/next/no-before-interactive-script-outside-document`
- `@next/next/no-css-tags`
- `@next/next/no-head-element`
- `@next/next/no-img-element`
- `@next/next/no-location-assign-relative-destination`
- `@next/next/no-page-custom-font`
- `@next/next/no-styled-jsx-in-document`
- `@next/next/no-title-in-document-head`
- `@next/next/no-typos`
- `@next/next/no-unwanted-polyfillio`

### packages/web/story-play

File: `packages/web/story-play/src/screens/now-screen.tsx`

Enabled rules: **83** errors, **0** warnings (83 total non-off).

**error** (83):

- `@tanstack/query/exhaustive-deps`
- `@tanstack/query/infinite-query-property-order`
- `@tanstack/query/mutation-property-order`
- `@tanstack/query/no-rest-destructuring`
- `@tanstack/query/no-unstable-deps`
- `@tanstack/query/no-void-query-fn`
- `@tanstack/query/stable-query-client`
- `@typescript-eslint/ban-ts-comment`
- `@typescript-eslint/consistent-type-imports`
- `@typescript-eslint/no-array-constructor`
- `@typescript-eslint/no-duplicate-enum-values`
- `@typescript-eslint/no-empty-object-type`
- `@typescript-eslint/no-explicit-any`
- `@typescript-eslint/no-extra-non-null-assertion`
- `@typescript-eslint/no-misused-new`
- `@typescript-eslint/no-namespace`
- `@typescript-eslint/no-non-null-asserted-optional-chain`
- `@typescript-eslint/no-require-imports`
- `@typescript-eslint/no-restricted-imports`
- `@typescript-eslint/no-this-alias`
- `@typescript-eslint/no-unnecessary-type-constraint`
- `@typescript-eslint/no-unsafe-declaration-merging`
- `@typescript-eslint/no-unsafe-function-type`
- `@typescript-eslint/no-unused-expressions`
- `@typescript-eslint/no-unused-vars`
- `@typescript-eslint/no-wrapper-object-types`
- `@typescript-eslint/prefer-as-const`
- `@typescript-eslint/prefer-namespace-keyword`
- `@typescript-eslint/triple-slash-reference`
- `curly`
- `for-direction`
- `no-async-promise-executor`
- `no-case-declarations`
- `no-compare-neg-zero`
- `no-cond-assign`
- `no-constant-binary-expression`
- `no-constant-condition`
- `no-control-regex`
- `no-debugger`
- `no-delete-var`
- `no-dupe-else-if`
- `no-duplicate-case`
- `no-empty`
- `no-empty-character-class`
- `no-empty-pattern`
- `no-empty-static-block`
- `no-ex-assign`
- `no-extra-boolean-cast`
- `no-fallthrough`
- `no-global-assign`
- `no-invalid-regexp`
- `no-irregular-whitespace`
- `no-loss-of-precision`
- `no-misleading-character-class`
- `no-nonoctal-decimal-escape`
- `no-octal`
- `no-prototype-builtins`
- `no-regex-spaces`
- `no-restricted-imports`
- `no-restricted-syntax`
- `no-self-assign`
- `no-shadow-restricted-names`
- `no-sparse-arrays`
- `no-unassigned-vars`
- `no-unexpected-multiline`
- `no-unsafe-finally`
- `no-unsafe-optional-chaining`
- `no-unused-labels`
- `no-unused-private-class-members`
- `no-useless-assignment`
- `no-useless-backreference`
- `no-useless-catch`
- `no-useless-escape`
- `no-var`
- `prefer-const`
- `prefer-rest-params`
- `prefer-spread`
- `preserve-caught-error`
- `react-hooks/exhaustive-deps`
- `react-hooks/rules-of-hooks`
- `require-yield`
- `use-isnan`
- `valid-typeof`

**warn** (0):

### infra/development

File: `infra/development/config.mjs`

Enabled rules: **83** errors, **0** warnings (83 total non-off).

**error** (83):

- `@typescript-eslint/ban-ts-comment`
- `@typescript-eslint/no-array-constructor`
- `@typescript-eslint/no-duplicate-enum-values`
- `@typescript-eslint/no-empty-object-type`
- `@typescript-eslint/no-explicit-any`
- `@typescript-eslint/no-extra-non-null-assertion`
- `@typescript-eslint/no-misused-new`
- `@typescript-eslint/no-namespace`
- `@typescript-eslint/no-non-null-asserted-optional-chain`
- `@typescript-eslint/no-require-imports`
- `@typescript-eslint/no-this-alias`
- `@typescript-eslint/no-unnecessary-type-constraint`
- `@typescript-eslint/no-unsafe-declaration-merging`
- `@typescript-eslint/no-unsafe-function-type`
- `@typescript-eslint/no-unused-expressions`
- `@typescript-eslint/no-unused-vars`
- `@typescript-eslint/no-wrapper-object-types`
- `@typescript-eslint/prefer-as-const`
- `@typescript-eslint/prefer-namespace-keyword`
- `@typescript-eslint/triple-slash-reference`
- `constructor-super`
- `for-direction`
- `getter-return`
- `no-async-promise-executor`
- `no-case-declarations`
- `no-class-assign`
- `no-compare-neg-zero`
- `no-cond-assign`
- `no-const-assign`
- `no-constant-binary-expression`
- `no-constant-condition`
- `no-control-regex`
- `no-debugger`
- `no-delete-var`
- `no-dupe-args`
- `no-dupe-class-members`
- `no-dupe-else-if`
- `no-dupe-keys`
- `no-duplicate-case`
- `no-empty`
- `no-empty-character-class`
- `no-empty-pattern`
- `no-empty-static-block`
- `no-ex-assign`
- `no-extra-boolean-cast`
- `no-fallthrough`
- `no-func-assign`
- `no-global-assign`
- `no-import-assign`
- `no-invalid-regexp`
- `no-irregular-whitespace`
- `no-loss-of-precision`
- `no-misleading-character-class`
- `no-new-native-nonconstructor`
- `no-nonoctal-decimal-escape`
- `no-obj-calls`
- `no-octal`
- `no-prototype-builtins`
- `no-redeclare`
- `no-regex-spaces`
- `no-self-assign`
- `no-setter-return`
- `no-shadow-restricted-names`
- `no-sparse-arrays`
- `no-this-before-super`
- `no-unassigned-vars`
- `no-undef`
- `no-unexpected-multiline`
- `no-unreachable`
- `no-unsafe-finally`
- `no-unsafe-negation`
- `no-unsafe-optional-chaining`
- `no-unused-labels`
- `no-unused-private-class-members`
- `no-useless-assignment`
- `no-useless-backreference`
- `no-useless-catch`
- `no-useless-escape`
- `no-with`
- `preserve-caught-error`
- `require-yield`
- `use-isnan`
- `valid-typeof`

**warn** (0):

## Preset rules beyond current effective config

Each row is a rule the installed preset export enables or sets differently than the effective config for that file (`preset` vs `effective`; `effective: null` means absent/off in print-config).

Full machine output: [ESLINT-CAPABILITY-COMPARISON.json](ESLINT-CAPABILITY-COMPARISON.json).

### apps/api (`apps/api/src/main.ts`)

#### typescript-eslint/recommended

Additional or changed versus effective: **2** rules.

- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/recommendedTypeChecked

Additional or changed versus effective: **25** rules.

- `@typescript-eslint/await-thenable`: preset ["error"]; effective null
- `@typescript-eslint/no-array-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-base-to-string`: preset ["error"]; effective null
- `@typescript-eslint/no-duplicate-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-floating-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-for-in-array`: preset ["error"]; effective null
- `@typescript-eslint/no-implied-eval`: preset ["error"]; effective null
- `@typescript-eslint/no-misused-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-redundant-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-argument`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-assignment`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-call`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-enum-comparison`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-member-access`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-return`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-unary-minus`: preset ["error"]; effective null
- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `@typescript-eslint/only-throw-error`: preset ["error"]; effective null
- `@typescript-eslint/prefer-promise-reject-errors`: preset ["error"]; effective null
- `@typescript-eslint/require-await`: preset ["error"]; effective null
- `@typescript-eslint/restrict-plus-operands`: preset ["error"]; effective null
- `@typescript-eslint/restrict-template-expressions`: preset ["error"]; effective null
- `@typescript-eslint/unbound-method`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/strictTypeChecked

Additional or changed versus effective: **52** rules.

- `@typescript-eslint/await-thenable`: preset ["error"]; effective null
- `@typescript-eslint/ban-ts-comment`: preset ["error",{"minimumDescriptionLength":10}]; effective ["error"]
- `@typescript-eslint/no-array-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-base-to-string`: preset ["error"]; effective null
- `@typescript-eslint/no-confusing-void-expression`: preset ["error"]; effective null
- `@typescript-eslint/no-deprecated`: preset ["error"]; effective null
- `@typescript-eslint/no-duplicate-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-dynamic-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-extraneous-class`: preset ["error"]; effective null
- `@typescript-eslint/no-floating-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-for-in-array`: preset ["error"]; effective null
- `@typescript-eslint/no-generated-empty-object-type`: preset ["error"]; effective null
- `@typescript-eslint/no-implied-eval`: preset ["error"]; effective null
- `@typescript-eslint/no-invalid-void-type`: preset ["error"]; effective null
- `@typescript-eslint/no-meaningless-void-operator`: preset ["error"]; effective null
- `@typescript-eslint/no-misused-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-misused-spread`: preset ["error"]; effective null
- `@typescript-eslint/no-mixed-enums`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-asserted-nullish-coalescing`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-redundant-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-boolean-literal-compare`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-condition`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-template-expression`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-arguments`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-conversion`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-parameters`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-argument`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-assignment`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-call`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-enum-comparison`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-member-access`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-return`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-unary-minus`: preset ["error"]; effective null
- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `@typescript-eslint/no-useless-constructor`: preset ["error"]; effective null
- `@typescript-eslint/no-useless-default-assignment`: preset ["error"]; effective null
- `@typescript-eslint/only-throw-error`: preset ["error"]; effective null
- `@typescript-eslint/prefer-literal-enum-member`: preset ["error"]; effective null
- … **12** more in JSON

#### typescript-eslint/stylisticTypeChecked

Additional or changed versus effective: **22** rules.

- `@typescript-eslint/adjacent-overload-signatures`: preset ["error"]; effective null
- `@typescript-eslint/array-type`: preset ["error"]; effective null
- `@typescript-eslint/ban-tslint-comment`: preset ["error"]; effective null
- `@typescript-eslint/class-literal-property-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-generic-constructors`: preset ["error"]; effective null
- `@typescript-eslint/consistent-indexed-object-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-assertions`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-definitions`: preset ["error"]; effective null
- `@typescript-eslint/dot-notation`: preset ["error"]; effective null
- `@typescript-eslint/no-confusing-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-empty-function`: preset ["error"]; effective null
- `@typescript-eslint/no-inferrable-types`: preset ["error"]; effective null
- `@typescript-eslint/non-nullable-type-assertion-style`: preset ["error"]; effective null
- `@typescript-eslint/prefer-find`: preset ["error"]; effective null
- `@typescript-eslint/prefer-for-of`: preset ["error"]; effective null
- `@typescript-eslint/prefer-function-type`: preset ["error"]; effective null
- `@typescript-eslint/prefer-includes`: preset ["error"]; effective null
- `@typescript-eslint/prefer-nullish-coalescing`: preset ["error"]; effective null
- `@typescript-eslint/prefer-optional-chain`: preset ["error"]; effective null
- `@typescript-eslint/prefer-regexp-exec`: preset ["error"]; effective null
- `@typescript-eslint/prefer-string-starts-ends-with`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/strict

Additional or changed versus effective: **11** rules.

- `@typescript-eslint/ban-ts-comment`: preset ["error",{"minimumDescriptionLength":10}]; effective ["error"]
- `@typescript-eslint/no-dynamic-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-extraneous-class`: preset ["error"]; effective null
- `@typescript-eslint/no-invalid-void-type`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-asserted-nullish-coalescing`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `@typescript-eslint/no-useless-constructor`: preset ["error"]; effective null
- `@typescript-eslint/prefer-literal-enum-member`: preset ["error"]; effective null
- `@typescript-eslint/unified-signatures`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/stylistic

Additional or changed versus effective: **14** rules.

- `@typescript-eslint/adjacent-overload-signatures`: preset ["error"]; effective null
- `@typescript-eslint/array-type`: preset ["error"]; effective null
- `@typescript-eslint/ban-tslint-comment`: preset ["error"]; effective null
- `@typescript-eslint/class-literal-property-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-generic-constructors`: preset ["error"]; effective null
- `@typescript-eslint/consistent-indexed-object-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-assertions`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-definitions`: preset ["error"]; effective null
- `@typescript-eslint/no-confusing-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-empty-function`: preset ["error"]; effective null
- `@typescript-eslint/no-inferrable-types`: preset ["error"]; effective null
- `@typescript-eslint/prefer-for-of`: preset ["error"]; effective null
- `@typescript-eslint/prefer-function-type`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### eslint-plugin-react-hooks/recommended

Additional or changed versus effective: **17** rules.

- `react-hooks/component-hook-factories`: preset ["error"]; effective null
- `react-hooks/config`: preset ["error"]; effective null
- `react-hooks/error-boundaries`: preset ["error"]; effective null
- `react-hooks/exhaustive-deps`: preset ["warn"]; effective null
- `react-hooks/gating`: preset ["error"]; effective null
- `react-hooks/globals`: preset ["error"]; effective null
- `react-hooks/immutability`: preset ["error"]; effective null
- `react-hooks/incompatible-library`: preset ["warn"]; effective null
- `react-hooks/preserve-manual-memoization`: preset ["error"]; effective null
- `react-hooks/purity`: preset ["error"]; effective null
- `react-hooks/refs`: preset ["error"]; effective null
- `react-hooks/rules-of-hooks`: preset ["error"]; effective null
- `react-hooks/set-state-in-effect`: preset ["error"]; effective null
- `react-hooks/set-state-in-render`: preset ["error"]; effective null
- `react-hooks/static-components`: preset ["error"]; effective null
- `react-hooks/unsupported-syntax`: preset ["warn"]; effective null
- `react-hooks/use-memo`: preset ["error"]; effective null

### apps/worker (`apps/worker/src/main.ts`)

#### typescript-eslint/recommended

Additional or changed versus effective: **2** rules.

- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/recommendedTypeChecked

Additional or changed versus effective: **25** rules.

- `@typescript-eslint/await-thenable`: preset ["error"]; effective null
- `@typescript-eslint/no-array-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-base-to-string`: preset ["error"]; effective null
- `@typescript-eslint/no-duplicate-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-floating-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-for-in-array`: preset ["error"]; effective null
- `@typescript-eslint/no-implied-eval`: preset ["error"]; effective null
- `@typescript-eslint/no-misused-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-redundant-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-argument`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-assignment`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-call`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-enum-comparison`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-member-access`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-return`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-unary-minus`: preset ["error"]; effective null
- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `@typescript-eslint/only-throw-error`: preset ["error"]; effective null
- `@typescript-eslint/prefer-promise-reject-errors`: preset ["error"]; effective null
- `@typescript-eslint/require-await`: preset ["error"]; effective null
- `@typescript-eslint/restrict-plus-operands`: preset ["error"]; effective null
- `@typescript-eslint/restrict-template-expressions`: preset ["error"]; effective null
- `@typescript-eslint/unbound-method`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/strictTypeChecked

Additional or changed versus effective: **52** rules.

- `@typescript-eslint/await-thenable`: preset ["error"]; effective null
- `@typescript-eslint/ban-ts-comment`: preset ["error",{"minimumDescriptionLength":10}]; effective ["error"]
- `@typescript-eslint/no-array-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-base-to-string`: preset ["error"]; effective null
- `@typescript-eslint/no-confusing-void-expression`: preset ["error"]; effective null
- `@typescript-eslint/no-deprecated`: preset ["error"]; effective null
- `@typescript-eslint/no-duplicate-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-dynamic-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-extraneous-class`: preset ["error"]; effective null
- `@typescript-eslint/no-floating-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-for-in-array`: preset ["error"]; effective null
- `@typescript-eslint/no-generated-empty-object-type`: preset ["error"]; effective null
- `@typescript-eslint/no-implied-eval`: preset ["error"]; effective null
- `@typescript-eslint/no-invalid-void-type`: preset ["error"]; effective null
- `@typescript-eslint/no-meaningless-void-operator`: preset ["error"]; effective null
- `@typescript-eslint/no-misused-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-misused-spread`: preset ["error"]; effective null
- `@typescript-eslint/no-mixed-enums`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-asserted-nullish-coalescing`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-redundant-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-boolean-literal-compare`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-condition`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-template-expression`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-arguments`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-conversion`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-parameters`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-argument`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-assignment`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-call`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-enum-comparison`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-member-access`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-return`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-unary-minus`: preset ["error"]; effective null
- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `@typescript-eslint/no-useless-constructor`: preset ["error"]; effective null
- `@typescript-eslint/no-useless-default-assignment`: preset ["error"]; effective null
- `@typescript-eslint/only-throw-error`: preset ["error"]; effective null
- `@typescript-eslint/prefer-literal-enum-member`: preset ["error"]; effective null
- … **12** more in JSON

#### typescript-eslint/stylisticTypeChecked

Additional or changed versus effective: **22** rules.

- `@typescript-eslint/adjacent-overload-signatures`: preset ["error"]; effective null
- `@typescript-eslint/array-type`: preset ["error"]; effective null
- `@typescript-eslint/ban-tslint-comment`: preset ["error"]; effective null
- `@typescript-eslint/class-literal-property-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-generic-constructors`: preset ["error"]; effective null
- `@typescript-eslint/consistent-indexed-object-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-assertions`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-definitions`: preset ["error"]; effective null
- `@typescript-eslint/dot-notation`: preset ["error"]; effective null
- `@typescript-eslint/no-confusing-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-empty-function`: preset ["error"]; effective null
- `@typescript-eslint/no-inferrable-types`: preset ["error"]; effective null
- `@typescript-eslint/non-nullable-type-assertion-style`: preset ["error"]; effective null
- `@typescript-eslint/prefer-find`: preset ["error"]; effective null
- `@typescript-eslint/prefer-for-of`: preset ["error"]; effective null
- `@typescript-eslint/prefer-function-type`: preset ["error"]; effective null
- `@typescript-eslint/prefer-includes`: preset ["error"]; effective null
- `@typescript-eslint/prefer-nullish-coalescing`: preset ["error"]; effective null
- `@typescript-eslint/prefer-optional-chain`: preset ["error"]; effective null
- `@typescript-eslint/prefer-regexp-exec`: preset ["error"]; effective null
- `@typescript-eslint/prefer-string-starts-ends-with`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/strict

Additional or changed versus effective: **11** rules.

- `@typescript-eslint/ban-ts-comment`: preset ["error",{"minimumDescriptionLength":10}]; effective ["error"]
- `@typescript-eslint/no-dynamic-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-extraneous-class`: preset ["error"]; effective null
- `@typescript-eslint/no-invalid-void-type`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-asserted-nullish-coalescing`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `@typescript-eslint/no-useless-constructor`: preset ["error"]; effective null
- `@typescript-eslint/prefer-literal-enum-member`: preset ["error"]; effective null
- `@typescript-eslint/unified-signatures`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/stylistic

Additional or changed versus effective: **14** rules.

- `@typescript-eslint/adjacent-overload-signatures`: preset ["error"]; effective null
- `@typescript-eslint/array-type`: preset ["error"]; effective null
- `@typescript-eslint/ban-tslint-comment`: preset ["error"]; effective null
- `@typescript-eslint/class-literal-property-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-generic-constructors`: preset ["error"]; effective null
- `@typescript-eslint/consistent-indexed-object-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-assertions`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-definitions`: preset ["error"]; effective null
- `@typescript-eslint/no-confusing-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-empty-function`: preset ["error"]; effective null
- `@typescript-eslint/no-inferrable-types`: preset ["error"]; effective null
- `@typescript-eslint/prefer-for-of`: preset ["error"]; effective null
- `@typescript-eslint/prefer-function-type`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### eslint-plugin-react-hooks/recommended

Additional or changed versus effective: **17** rules.

- `react-hooks/component-hook-factories`: preset ["error"]; effective null
- `react-hooks/config`: preset ["error"]; effective null
- `react-hooks/error-boundaries`: preset ["error"]; effective null
- `react-hooks/exhaustive-deps`: preset ["warn"]; effective null
- `react-hooks/gating`: preset ["error"]; effective null
- `react-hooks/globals`: preset ["error"]; effective null
- `react-hooks/immutability`: preset ["error"]; effective null
- `react-hooks/incompatible-library`: preset ["warn"]; effective null
- `react-hooks/preserve-manual-memoization`: preset ["error"]; effective null
- `react-hooks/purity`: preset ["error"]; effective null
- `react-hooks/refs`: preset ["error"]; effective null
- `react-hooks/rules-of-hooks`: preset ["error"]; effective null
- `react-hooks/set-state-in-effect`: preset ["error"]; effective null
- `react-hooks/set-state-in-render`: preset ["error"]; effective null
- `react-hooks/static-components`: preset ["error"]; effective null
- `react-hooks/unsupported-syntax`: preset ["warn"]; effective null
- `react-hooks/use-memo`: preset ["error"]; effective null

### packages/domain/story-play (`packages/domain/story-play/src/commands/decision.ts`)

#### typescript-eslint/recommended

Additional or changed versus effective: **2** rules.

- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/recommendedTypeChecked

Additional or changed versus effective: **25** rules.

- `@typescript-eslint/await-thenable`: preset ["error"]; effective null
- `@typescript-eslint/no-array-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-base-to-string`: preset ["error"]; effective null
- `@typescript-eslint/no-duplicate-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-floating-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-for-in-array`: preset ["error"]; effective null
- `@typescript-eslint/no-implied-eval`: preset ["error"]; effective null
- `@typescript-eslint/no-misused-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-redundant-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-argument`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-assignment`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-call`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-enum-comparison`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-member-access`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-return`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-unary-minus`: preset ["error"]; effective null
- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `@typescript-eslint/only-throw-error`: preset ["error"]; effective null
- `@typescript-eslint/prefer-promise-reject-errors`: preset ["error"]; effective null
- `@typescript-eslint/require-await`: preset ["error"]; effective null
- `@typescript-eslint/restrict-plus-operands`: preset ["error"]; effective null
- `@typescript-eslint/restrict-template-expressions`: preset ["error"]; effective null
- `@typescript-eslint/unbound-method`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/strictTypeChecked

Additional or changed versus effective: **52** rules.

- `@typescript-eslint/await-thenable`: preset ["error"]; effective null
- `@typescript-eslint/ban-ts-comment`: preset ["error",{"minimumDescriptionLength":10}]; effective ["error"]
- `@typescript-eslint/no-array-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-base-to-string`: preset ["error"]; effective null
- `@typescript-eslint/no-confusing-void-expression`: preset ["error"]; effective null
- `@typescript-eslint/no-deprecated`: preset ["error"]; effective null
- `@typescript-eslint/no-duplicate-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-dynamic-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-extraneous-class`: preset ["error"]; effective null
- `@typescript-eslint/no-floating-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-for-in-array`: preset ["error"]; effective null
- `@typescript-eslint/no-generated-empty-object-type`: preset ["error"]; effective null
- `@typescript-eslint/no-implied-eval`: preset ["error"]; effective null
- `@typescript-eslint/no-invalid-void-type`: preset ["error"]; effective null
- `@typescript-eslint/no-meaningless-void-operator`: preset ["error"]; effective null
- `@typescript-eslint/no-misused-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-misused-spread`: preset ["error"]; effective null
- `@typescript-eslint/no-mixed-enums`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-asserted-nullish-coalescing`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-redundant-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-boolean-literal-compare`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-condition`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-template-expression`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-arguments`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-conversion`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-parameters`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-argument`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-assignment`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-call`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-enum-comparison`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-member-access`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-return`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-unary-minus`: preset ["error"]; effective null
- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `@typescript-eslint/no-useless-constructor`: preset ["error"]; effective null
- `@typescript-eslint/no-useless-default-assignment`: preset ["error"]; effective null
- `@typescript-eslint/only-throw-error`: preset ["error"]; effective null
- `@typescript-eslint/prefer-literal-enum-member`: preset ["error"]; effective null
- … **12** more in JSON

#### typescript-eslint/stylisticTypeChecked

Additional or changed versus effective: **22** rules.

- `@typescript-eslint/adjacent-overload-signatures`: preset ["error"]; effective null
- `@typescript-eslint/array-type`: preset ["error"]; effective null
- `@typescript-eslint/ban-tslint-comment`: preset ["error"]; effective null
- `@typescript-eslint/class-literal-property-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-generic-constructors`: preset ["error"]; effective null
- `@typescript-eslint/consistent-indexed-object-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-assertions`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-definitions`: preset ["error"]; effective null
- `@typescript-eslint/dot-notation`: preset ["error"]; effective null
- `@typescript-eslint/no-confusing-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-empty-function`: preset ["error"]; effective null
- `@typescript-eslint/no-inferrable-types`: preset ["error"]; effective null
- `@typescript-eslint/non-nullable-type-assertion-style`: preset ["error"]; effective null
- `@typescript-eslint/prefer-find`: preset ["error"]; effective null
- `@typescript-eslint/prefer-for-of`: preset ["error"]; effective null
- `@typescript-eslint/prefer-function-type`: preset ["error"]; effective null
- `@typescript-eslint/prefer-includes`: preset ["error"]; effective null
- `@typescript-eslint/prefer-nullish-coalescing`: preset ["error"]; effective null
- `@typescript-eslint/prefer-optional-chain`: preset ["error"]; effective null
- `@typescript-eslint/prefer-regexp-exec`: preset ["error"]; effective null
- `@typescript-eslint/prefer-string-starts-ends-with`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/strict

Additional or changed versus effective: **11** rules.

- `@typescript-eslint/ban-ts-comment`: preset ["error",{"minimumDescriptionLength":10}]; effective ["error"]
- `@typescript-eslint/no-dynamic-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-extraneous-class`: preset ["error"]; effective null
- `@typescript-eslint/no-invalid-void-type`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-asserted-nullish-coalescing`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `@typescript-eslint/no-useless-constructor`: preset ["error"]; effective null
- `@typescript-eslint/prefer-literal-enum-member`: preset ["error"]; effective null
- `@typescript-eslint/unified-signatures`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/stylistic

Additional or changed versus effective: **14** rules.

- `@typescript-eslint/adjacent-overload-signatures`: preset ["error"]; effective null
- `@typescript-eslint/array-type`: preset ["error"]; effective null
- `@typescript-eslint/ban-tslint-comment`: preset ["error"]; effective null
- `@typescript-eslint/class-literal-property-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-generic-constructors`: preset ["error"]; effective null
- `@typescript-eslint/consistent-indexed-object-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-assertions`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-definitions`: preset ["error"]; effective null
- `@typescript-eslint/no-confusing-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-empty-function`: preset ["error"]; effective null
- `@typescript-eslint/no-inferrable-types`: preset ["error"]; effective null
- `@typescript-eslint/prefer-for-of`: preset ["error"]; effective null
- `@typescript-eslint/prefer-function-type`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### eslint-plugin-react-hooks/recommended

Additional or changed versus effective: **17** rules.

- `react-hooks/component-hook-factories`: preset ["error"]; effective null
- `react-hooks/config`: preset ["error"]; effective null
- `react-hooks/error-boundaries`: preset ["error"]; effective null
- `react-hooks/exhaustive-deps`: preset ["warn"]; effective null
- `react-hooks/gating`: preset ["error"]; effective null
- `react-hooks/globals`: preset ["error"]; effective null
- `react-hooks/immutability`: preset ["error"]; effective null
- `react-hooks/incompatible-library`: preset ["warn"]; effective null
- `react-hooks/preserve-manual-memoization`: preset ["error"]; effective null
- `react-hooks/purity`: preset ["error"]; effective null
- `react-hooks/refs`: preset ["error"]; effective null
- `react-hooks/rules-of-hooks`: preset ["error"]; effective null
- `react-hooks/set-state-in-effect`: preset ["error"]; effective null
- `react-hooks/set-state-in-render`: preset ["error"]; effective null
- `react-hooks/static-components`: preset ["error"]; effective null
- `react-hooks/unsupported-syntax`: preset ["warn"]; effective null
- `react-hooks/use-memo`: preset ["error"]; effective null

### packages/ai/models (`packages/ai/models/src/execution/step-invoker.ts`)

#### typescript-eslint/recommended

Additional or changed versus effective: **2** rules.

- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/recommendedTypeChecked

Additional or changed versus effective: **25** rules.

- `@typescript-eslint/await-thenable`: preset ["error"]; effective null
- `@typescript-eslint/no-array-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-base-to-string`: preset ["error"]; effective null
- `@typescript-eslint/no-duplicate-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-floating-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-for-in-array`: preset ["error"]; effective null
- `@typescript-eslint/no-implied-eval`: preset ["error"]; effective null
- `@typescript-eslint/no-misused-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-redundant-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-argument`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-assignment`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-call`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-enum-comparison`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-member-access`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-return`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-unary-minus`: preset ["error"]; effective null
- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `@typescript-eslint/only-throw-error`: preset ["error"]; effective null
- `@typescript-eslint/prefer-promise-reject-errors`: preset ["error"]; effective null
- `@typescript-eslint/require-await`: preset ["error"]; effective null
- `@typescript-eslint/restrict-plus-operands`: preset ["error"]; effective null
- `@typescript-eslint/restrict-template-expressions`: preset ["error"]; effective null
- `@typescript-eslint/unbound-method`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/strictTypeChecked

Additional or changed versus effective: **52** rules.

- `@typescript-eslint/await-thenable`: preset ["error"]; effective null
- `@typescript-eslint/ban-ts-comment`: preset ["error",{"minimumDescriptionLength":10}]; effective ["error"]
- `@typescript-eslint/no-array-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-base-to-string`: preset ["error"]; effective null
- `@typescript-eslint/no-confusing-void-expression`: preset ["error"]; effective null
- `@typescript-eslint/no-deprecated`: preset ["error"]; effective null
- `@typescript-eslint/no-duplicate-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-dynamic-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-extraneous-class`: preset ["error"]; effective null
- `@typescript-eslint/no-floating-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-for-in-array`: preset ["error"]; effective null
- `@typescript-eslint/no-generated-empty-object-type`: preset ["error"]; effective null
- `@typescript-eslint/no-implied-eval`: preset ["error"]; effective null
- `@typescript-eslint/no-invalid-void-type`: preset ["error"]; effective null
- `@typescript-eslint/no-meaningless-void-operator`: preset ["error"]; effective null
- `@typescript-eslint/no-misused-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-misused-spread`: preset ["error"]; effective null
- `@typescript-eslint/no-mixed-enums`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-asserted-nullish-coalescing`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-redundant-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-boolean-literal-compare`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-condition`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-template-expression`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-arguments`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-conversion`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-parameters`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-argument`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-assignment`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-call`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-enum-comparison`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-member-access`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-return`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-unary-minus`: preset ["error"]; effective null
- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `@typescript-eslint/no-useless-constructor`: preset ["error"]; effective null
- `@typescript-eslint/no-useless-default-assignment`: preset ["error"]; effective null
- `@typescript-eslint/only-throw-error`: preset ["error"]; effective null
- `@typescript-eslint/prefer-literal-enum-member`: preset ["error"]; effective null
- … **12** more in JSON

#### typescript-eslint/stylisticTypeChecked

Additional or changed versus effective: **22** rules.

- `@typescript-eslint/adjacent-overload-signatures`: preset ["error"]; effective null
- `@typescript-eslint/array-type`: preset ["error"]; effective null
- `@typescript-eslint/ban-tslint-comment`: preset ["error"]; effective null
- `@typescript-eslint/class-literal-property-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-generic-constructors`: preset ["error"]; effective null
- `@typescript-eslint/consistent-indexed-object-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-assertions`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-definitions`: preset ["error"]; effective null
- `@typescript-eslint/dot-notation`: preset ["error"]; effective null
- `@typescript-eslint/no-confusing-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-empty-function`: preset ["error"]; effective null
- `@typescript-eslint/no-inferrable-types`: preset ["error"]; effective null
- `@typescript-eslint/non-nullable-type-assertion-style`: preset ["error"]; effective null
- `@typescript-eslint/prefer-find`: preset ["error"]; effective null
- `@typescript-eslint/prefer-for-of`: preset ["error"]; effective null
- `@typescript-eslint/prefer-function-type`: preset ["error"]; effective null
- `@typescript-eslint/prefer-includes`: preset ["error"]; effective null
- `@typescript-eslint/prefer-nullish-coalescing`: preset ["error"]; effective null
- `@typescript-eslint/prefer-optional-chain`: preset ["error"]; effective null
- `@typescript-eslint/prefer-regexp-exec`: preset ["error"]; effective null
- `@typescript-eslint/prefer-string-starts-ends-with`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/strict

Additional or changed versus effective: **11** rules.

- `@typescript-eslint/ban-ts-comment`: preset ["error",{"minimumDescriptionLength":10}]; effective ["error"]
- `@typescript-eslint/no-dynamic-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-extraneous-class`: preset ["error"]; effective null
- `@typescript-eslint/no-invalid-void-type`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-asserted-nullish-coalescing`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `@typescript-eslint/no-useless-constructor`: preset ["error"]; effective null
- `@typescript-eslint/prefer-literal-enum-member`: preset ["error"]; effective null
- `@typescript-eslint/unified-signatures`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/stylistic

Additional or changed versus effective: **14** rules.

- `@typescript-eslint/adjacent-overload-signatures`: preset ["error"]; effective null
- `@typescript-eslint/array-type`: preset ["error"]; effective null
- `@typescript-eslint/ban-tslint-comment`: preset ["error"]; effective null
- `@typescript-eslint/class-literal-property-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-generic-constructors`: preset ["error"]; effective null
- `@typescript-eslint/consistent-indexed-object-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-assertions`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-definitions`: preset ["error"]; effective null
- `@typescript-eslint/no-confusing-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-empty-function`: preset ["error"]; effective null
- `@typescript-eslint/no-inferrable-types`: preset ["error"]; effective null
- `@typescript-eslint/prefer-for-of`: preset ["error"]; effective null
- `@typescript-eslint/prefer-function-type`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### eslint-plugin-react-hooks/recommended

Additional or changed versus effective: **17** rules.

- `react-hooks/component-hook-factories`: preset ["error"]; effective null
- `react-hooks/config`: preset ["error"]; effective null
- `react-hooks/error-boundaries`: preset ["error"]; effective null
- `react-hooks/exhaustive-deps`: preset ["warn"]; effective null
- `react-hooks/gating`: preset ["error"]; effective null
- `react-hooks/globals`: preset ["error"]; effective null
- `react-hooks/immutability`: preset ["error"]; effective null
- `react-hooks/incompatible-library`: preset ["warn"]; effective null
- `react-hooks/preserve-manual-memoization`: preset ["error"]; effective null
- `react-hooks/purity`: preset ["error"]; effective null
- `react-hooks/refs`: preset ["error"]; effective null
- `react-hooks/rules-of-hooks`: preset ["error"]; effective null
- `react-hooks/set-state-in-effect`: preset ["error"]; effective null
- `react-hooks/set-state-in-render`: preset ["error"]; effective null
- `react-hooks/static-components`: preset ["error"]; effective null
- `react-hooks/unsupported-syntax`: preset ["warn"]; effective null
- `react-hooks/use-memo`: preset ["error"]; effective null

### packages/commerce/usage (`packages/commerce/usage/src/budgets.ts`)

#### typescript-eslint/recommended

Additional or changed versus effective: **2** rules.

- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/recommendedTypeChecked

Additional or changed versus effective: **25** rules.

- `@typescript-eslint/await-thenable`: preset ["error"]; effective null
- `@typescript-eslint/no-array-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-base-to-string`: preset ["error"]; effective null
- `@typescript-eslint/no-duplicate-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-floating-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-for-in-array`: preset ["error"]; effective null
- `@typescript-eslint/no-implied-eval`: preset ["error"]; effective null
- `@typescript-eslint/no-misused-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-redundant-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-argument`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-assignment`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-call`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-enum-comparison`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-member-access`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-return`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-unary-minus`: preset ["error"]; effective null
- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `@typescript-eslint/only-throw-error`: preset ["error"]; effective null
- `@typescript-eslint/prefer-promise-reject-errors`: preset ["error"]; effective null
- `@typescript-eslint/require-await`: preset ["error"]; effective null
- `@typescript-eslint/restrict-plus-operands`: preset ["error"]; effective null
- `@typescript-eslint/restrict-template-expressions`: preset ["error"]; effective null
- `@typescript-eslint/unbound-method`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/strictTypeChecked

Additional or changed versus effective: **52** rules.

- `@typescript-eslint/await-thenable`: preset ["error"]; effective null
- `@typescript-eslint/ban-ts-comment`: preset ["error",{"minimumDescriptionLength":10}]; effective ["error"]
- `@typescript-eslint/no-array-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-base-to-string`: preset ["error"]; effective null
- `@typescript-eslint/no-confusing-void-expression`: preset ["error"]; effective null
- `@typescript-eslint/no-deprecated`: preset ["error"]; effective null
- `@typescript-eslint/no-duplicate-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-dynamic-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-extraneous-class`: preset ["error"]; effective null
- `@typescript-eslint/no-floating-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-for-in-array`: preset ["error"]; effective null
- `@typescript-eslint/no-generated-empty-object-type`: preset ["error"]; effective null
- `@typescript-eslint/no-implied-eval`: preset ["error"]; effective null
- `@typescript-eslint/no-invalid-void-type`: preset ["error"]; effective null
- `@typescript-eslint/no-meaningless-void-operator`: preset ["error"]; effective null
- `@typescript-eslint/no-misused-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-misused-spread`: preset ["error"]; effective null
- `@typescript-eslint/no-mixed-enums`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-asserted-nullish-coalescing`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-redundant-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-boolean-literal-compare`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-condition`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-template-expression`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-arguments`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-conversion`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-parameters`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-argument`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-assignment`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-call`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-enum-comparison`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-member-access`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-return`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-unary-minus`: preset ["error"]; effective null
- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `@typescript-eslint/no-useless-constructor`: preset ["error"]; effective null
- `@typescript-eslint/no-useless-default-assignment`: preset ["error"]; effective null
- `@typescript-eslint/only-throw-error`: preset ["error"]; effective null
- `@typescript-eslint/prefer-literal-enum-member`: preset ["error"]; effective null
- … **12** more in JSON

#### typescript-eslint/stylisticTypeChecked

Additional or changed versus effective: **22** rules.

- `@typescript-eslint/adjacent-overload-signatures`: preset ["error"]; effective null
- `@typescript-eslint/array-type`: preset ["error"]; effective null
- `@typescript-eslint/ban-tslint-comment`: preset ["error"]; effective null
- `@typescript-eslint/class-literal-property-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-generic-constructors`: preset ["error"]; effective null
- `@typescript-eslint/consistent-indexed-object-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-assertions`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-definitions`: preset ["error"]; effective null
- `@typescript-eslint/dot-notation`: preset ["error"]; effective null
- `@typescript-eslint/no-confusing-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-empty-function`: preset ["error"]; effective null
- `@typescript-eslint/no-inferrable-types`: preset ["error"]; effective null
- `@typescript-eslint/non-nullable-type-assertion-style`: preset ["error"]; effective null
- `@typescript-eslint/prefer-find`: preset ["error"]; effective null
- `@typescript-eslint/prefer-for-of`: preset ["error"]; effective null
- `@typescript-eslint/prefer-function-type`: preset ["error"]; effective null
- `@typescript-eslint/prefer-includes`: preset ["error"]; effective null
- `@typescript-eslint/prefer-nullish-coalescing`: preset ["error"]; effective null
- `@typescript-eslint/prefer-optional-chain`: preset ["error"]; effective null
- `@typescript-eslint/prefer-regexp-exec`: preset ["error"]; effective null
- `@typescript-eslint/prefer-string-starts-ends-with`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/strict

Additional or changed versus effective: **11** rules.

- `@typescript-eslint/ban-ts-comment`: preset ["error",{"minimumDescriptionLength":10}]; effective ["error"]
- `@typescript-eslint/no-dynamic-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-extraneous-class`: preset ["error"]; effective null
- `@typescript-eslint/no-invalid-void-type`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-asserted-nullish-coalescing`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `@typescript-eslint/no-useless-constructor`: preset ["error"]; effective null
- `@typescript-eslint/prefer-literal-enum-member`: preset ["error"]; effective null
- `@typescript-eslint/unified-signatures`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/stylistic

Additional or changed versus effective: **14** rules.

- `@typescript-eslint/adjacent-overload-signatures`: preset ["error"]; effective null
- `@typescript-eslint/array-type`: preset ["error"]; effective null
- `@typescript-eslint/ban-tslint-comment`: preset ["error"]; effective null
- `@typescript-eslint/class-literal-property-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-generic-constructors`: preset ["error"]; effective null
- `@typescript-eslint/consistent-indexed-object-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-assertions`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-definitions`: preset ["error"]; effective null
- `@typescript-eslint/no-confusing-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-empty-function`: preset ["error"]; effective null
- `@typescript-eslint/no-inferrable-types`: preset ["error"]; effective null
- `@typescript-eslint/prefer-for-of`: preset ["error"]; effective null
- `@typescript-eslint/prefer-function-type`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### eslint-plugin-react-hooks/recommended

Additional or changed versus effective: **17** rules.

- `react-hooks/component-hook-factories`: preset ["error"]; effective null
- `react-hooks/config`: preset ["error"]; effective null
- `react-hooks/error-boundaries`: preset ["error"]; effective null
- `react-hooks/exhaustive-deps`: preset ["warn"]; effective null
- `react-hooks/gating`: preset ["error"]; effective null
- `react-hooks/globals`: preset ["error"]; effective null
- `react-hooks/immutability`: preset ["error"]; effective null
- `react-hooks/incompatible-library`: preset ["warn"]; effective null
- `react-hooks/preserve-manual-memoization`: preset ["error"]; effective null
- `react-hooks/purity`: preset ["error"]; effective null
- `react-hooks/refs`: preset ["error"]; effective null
- `react-hooks/rules-of-hooks`: preset ["error"]; effective null
- `react-hooks/set-state-in-effect`: preset ["error"]; effective null
- `react-hooks/set-state-in-render`: preset ["error"]; effective null
- `react-hooks/static-components`: preset ["error"]; effective null
- `react-hooks/unsupported-syntax`: preset ["warn"]; effective null
- `react-hooks/use-memo`: preset ["error"]; effective null

### apps/web (`apps/web/app/page.tsx`)

#### typescript-eslint/recommended

Additional or changed versus effective: **2** rules.

- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/recommendedTypeChecked

Additional or changed versus effective: **25** rules.

- `@typescript-eslint/await-thenable`: preset ["error"]; effective null
- `@typescript-eslint/no-array-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-base-to-string`: preset ["error"]; effective null
- `@typescript-eslint/no-duplicate-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-floating-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-for-in-array`: preset ["error"]; effective null
- `@typescript-eslint/no-implied-eval`: preset ["error"]; effective null
- `@typescript-eslint/no-misused-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-redundant-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-argument`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-assignment`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-call`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-enum-comparison`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-member-access`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-return`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-unary-minus`: preset ["error"]; effective null
- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `@typescript-eslint/only-throw-error`: preset ["error"]; effective null
- `@typescript-eslint/prefer-promise-reject-errors`: preset ["error"]; effective null
- `@typescript-eslint/require-await`: preset ["error"]; effective null
- `@typescript-eslint/restrict-plus-operands`: preset ["error"]; effective null
- `@typescript-eslint/restrict-template-expressions`: preset ["error"]; effective null
- `@typescript-eslint/unbound-method`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/strictTypeChecked

Additional or changed versus effective: **52** rules.

- `@typescript-eslint/await-thenable`: preset ["error"]; effective null
- `@typescript-eslint/ban-ts-comment`: preset ["error",{"minimumDescriptionLength":10}]; effective ["error"]
- `@typescript-eslint/no-array-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-base-to-string`: preset ["error"]; effective null
- `@typescript-eslint/no-confusing-void-expression`: preset ["error"]; effective null
- `@typescript-eslint/no-deprecated`: preset ["error"]; effective null
- `@typescript-eslint/no-duplicate-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-dynamic-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-extraneous-class`: preset ["error"]; effective null
- `@typescript-eslint/no-floating-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-for-in-array`: preset ["error"]; effective null
- `@typescript-eslint/no-generated-empty-object-type`: preset ["error"]; effective null
- `@typescript-eslint/no-implied-eval`: preset ["error"]; effective null
- `@typescript-eslint/no-invalid-void-type`: preset ["error"]; effective null
- `@typescript-eslint/no-meaningless-void-operator`: preset ["error"]; effective null
- `@typescript-eslint/no-misused-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-misused-spread`: preset ["error"]; effective null
- `@typescript-eslint/no-mixed-enums`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-asserted-nullish-coalescing`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-redundant-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-boolean-literal-compare`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-condition`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-template-expression`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-arguments`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-conversion`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-parameters`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-argument`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-assignment`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-call`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-enum-comparison`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-member-access`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-return`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-unary-minus`: preset ["error"]; effective null
- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `@typescript-eslint/no-useless-constructor`: preset ["error"]; effective null
- `@typescript-eslint/no-useless-default-assignment`: preset ["error"]; effective null
- `@typescript-eslint/only-throw-error`: preset ["error"]; effective null
- `@typescript-eslint/prefer-literal-enum-member`: preset ["error"]; effective null
- … **12** more in JSON

#### typescript-eslint/stylisticTypeChecked

Additional or changed versus effective: **22** rules.

- `@typescript-eslint/adjacent-overload-signatures`: preset ["error"]; effective null
- `@typescript-eslint/array-type`: preset ["error"]; effective null
- `@typescript-eslint/ban-tslint-comment`: preset ["error"]; effective null
- `@typescript-eslint/class-literal-property-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-generic-constructors`: preset ["error"]; effective null
- `@typescript-eslint/consistent-indexed-object-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-assertions`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-definitions`: preset ["error"]; effective null
- `@typescript-eslint/dot-notation`: preset ["error"]; effective null
- `@typescript-eslint/no-confusing-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-empty-function`: preset ["error"]; effective null
- `@typescript-eslint/no-inferrable-types`: preset ["error"]; effective null
- `@typescript-eslint/non-nullable-type-assertion-style`: preset ["error"]; effective null
- `@typescript-eslint/prefer-find`: preset ["error"]; effective null
- `@typescript-eslint/prefer-for-of`: preset ["error"]; effective null
- `@typescript-eslint/prefer-function-type`: preset ["error"]; effective null
- `@typescript-eslint/prefer-includes`: preset ["error"]; effective null
- `@typescript-eslint/prefer-nullish-coalescing`: preset ["error"]; effective null
- `@typescript-eslint/prefer-optional-chain`: preset ["error"]; effective null
- `@typescript-eslint/prefer-regexp-exec`: preset ["error"]; effective null
- `@typescript-eslint/prefer-string-starts-ends-with`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/strict

Additional or changed versus effective: **11** rules.

- `@typescript-eslint/ban-ts-comment`: preset ["error",{"minimumDescriptionLength":10}]; effective ["error"]
- `@typescript-eslint/no-dynamic-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-extraneous-class`: preset ["error"]; effective null
- `@typescript-eslint/no-invalid-void-type`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-asserted-nullish-coalescing`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `@typescript-eslint/no-useless-constructor`: preset ["error"]; effective null
- `@typescript-eslint/prefer-literal-enum-member`: preset ["error"]; effective null
- `@typescript-eslint/unified-signatures`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/stylistic

Additional or changed versus effective: **14** rules.

- `@typescript-eslint/adjacent-overload-signatures`: preset ["error"]; effective null
- `@typescript-eslint/array-type`: preset ["error"]; effective null
- `@typescript-eslint/ban-tslint-comment`: preset ["error"]; effective null
- `@typescript-eslint/class-literal-property-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-generic-constructors`: preset ["error"]; effective null
- `@typescript-eslint/consistent-indexed-object-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-assertions`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-definitions`: preset ["error"]; effective null
- `@typescript-eslint/no-confusing-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-empty-function`: preset ["error"]; effective null
- `@typescript-eslint/no-inferrable-types`: preset ["error"]; effective null
- `@typescript-eslint/prefer-for-of`: preset ["error"]; effective null
- `@typescript-eslint/prefer-function-type`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### eslint-plugin-react-hooks/recommended

Additional or changed versus effective: **16** rules.

- `react-hooks/component-hook-factories`: preset ["error"]; effective null
- `react-hooks/config`: preset ["error"]; effective null
- `react-hooks/error-boundaries`: preset ["error"]; effective null
- `react-hooks/exhaustive-deps`: preset ["warn"]; effective ["error"]
- `react-hooks/gating`: preset ["error"]; effective null
- `react-hooks/globals`: preset ["error"]; effective null
- `react-hooks/immutability`: preset ["error"]; effective null
- `react-hooks/incompatible-library`: preset ["warn"]; effective null
- `react-hooks/preserve-manual-memoization`: preset ["error"]; effective null
- `react-hooks/purity`: preset ["error"]; effective null
- `react-hooks/refs`: preset ["error"]; effective null
- `react-hooks/set-state-in-effect`: preset ["error"]; effective null
- `react-hooks/set-state-in-render`: preset ["error"]; effective null
- `react-hooks/static-components`: preset ["error"]; effective null
- `react-hooks/unsupported-syntax`: preset ["warn"]; effective null
- `react-hooks/use-memo`: preset ["error"]; effective null

### packages/web/story-play (`packages/web/story-play/src/screens/now-screen.tsx`)

#### typescript-eslint/recommended

Additional or changed versus effective: **2** rules.

- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/recommendedTypeChecked

Additional or changed versus effective: **25** rules.

- `@typescript-eslint/await-thenable`: preset ["error"]; effective null
- `@typescript-eslint/no-array-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-base-to-string`: preset ["error"]; effective null
- `@typescript-eslint/no-duplicate-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-floating-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-for-in-array`: preset ["error"]; effective null
- `@typescript-eslint/no-implied-eval`: preset ["error"]; effective null
- `@typescript-eslint/no-misused-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-redundant-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-argument`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-assignment`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-call`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-enum-comparison`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-member-access`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-return`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-unary-minus`: preset ["error"]; effective null
- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `@typescript-eslint/only-throw-error`: preset ["error"]; effective null
- `@typescript-eslint/prefer-promise-reject-errors`: preset ["error"]; effective null
- `@typescript-eslint/require-await`: preset ["error"]; effective null
- `@typescript-eslint/restrict-plus-operands`: preset ["error"]; effective null
- `@typescript-eslint/restrict-template-expressions`: preset ["error"]; effective null
- `@typescript-eslint/unbound-method`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/strictTypeChecked

Additional or changed versus effective: **52** rules.

- `@typescript-eslint/await-thenable`: preset ["error"]; effective null
- `@typescript-eslint/ban-ts-comment`: preset ["error",{"minimumDescriptionLength":10}]; effective ["error"]
- `@typescript-eslint/no-array-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-base-to-string`: preset ["error"]; effective null
- `@typescript-eslint/no-confusing-void-expression`: preset ["error"]; effective null
- `@typescript-eslint/no-deprecated`: preset ["error"]; effective null
- `@typescript-eslint/no-duplicate-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-dynamic-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-extraneous-class`: preset ["error"]; effective null
- `@typescript-eslint/no-floating-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-for-in-array`: preset ["error"]; effective null
- `@typescript-eslint/no-generated-empty-object-type`: preset ["error"]; effective null
- `@typescript-eslint/no-implied-eval`: preset ["error"]; effective null
- `@typescript-eslint/no-invalid-void-type`: preset ["error"]; effective null
- `@typescript-eslint/no-meaningless-void-operator`: preset ["error"]; effective null
- `@typescript-eslint/no-misused-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-misused-spread`: preset ["error"]; effective null
- `@typescript-eslint/no-mixed-enums`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-asserted-nullish-coalescing`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-redundant-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-boolean-literal-compare`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-condition`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-template-expression`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-arguments`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-conversion`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-parameters`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-argument`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-assignment`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-call`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-enum-comparison`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-member-access`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-return`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-unary-minus`: preset ["error"]; effective null
- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `@typescript-eslint/no-useless-constructor`: preset ["error"]; effective null
- `@typescript-eslint/no-useless-default-assignment`: preset ["error"]; effective null
- `@typescript-eslint/only-throw-error`: preset ["error"]; effective null
- `@typescript-eslint/prefer-literal-enum-member`: preset ["error"]; effective null
- … **12** more in JSON

#### typescript-eslint/stylisticTypeChecked

Additional or changed versus effective: **22** rules.

- `@typescript-eslint/adjacent-overload-signatures`: preset ["error"]; effective null
- `@typescript-eslint/array-type`: preset ["error"]; effective null
- `@typescript-eslint/ban-tslint-comment`: preset ["error"]; effective null
- `@typescript-eslint/class-literal-property-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-generic-constructors`: preset ["error"]; effective null
- `@typescript-eslint/consistent-indexed-object-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-assertions`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-definitions`: preset ["error"]; effective null
- `@typescript-eslint/dot-notation`: preset ["error"]; effective null
- `@typescript-eslint/no-confusing-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-empty-function`: preset ["error"]; effective null
- `@typescript-eslint/no-inferrable-types`: preset ["error"]; effective null
- `@typescript-eslint/non-nullable-type-assertion-style`: preset ["error"]; effective null
- `@typescript-eslint/prefer-find`: preset ["error"]; effective null
- `@typescript-eslint/prefer-for-of`: preset ["error"]; effective null
- `@typescript-eslint/prefer-function-type`: preset ["error"]; effective null
- `@typescript-eslint/prefer-includes`: preset ["error"]; effective null
- `@typescript-eslint/prefer-nullish-coalescing`: preset ["error"]; effective null
- `@typescript-eslint/prefer-optional-chain`: preset ["error"]; effective null
- `@typescript-eslint/prefer-regexp-exec`: preset ["error"]; effective null
- `@typescript-eslint/prefer-string-starts-ends-with`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/strict

Additional or changed versus effective: **11** rules.

- `@typescript-eslint/ban-ts-comment`: preset ["error",{"minimumDescriptionLength":10}]; effective ["error"]
- `@typescript-eslint/no-dynamic-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-extraneous-class`: preset ["error"]; effective null
- `@typescript-eslint/no-invalid-void-type`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-asserted-nullish-coalescing`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `@typescript-eslint/no-useless-constructor`: preset ["error"]; effective null
- `@typescript-eslint/prefer-literal-enum-member`: preset ["error"]; effective null
- `@typescript-eslint/unified-signatures`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### typescript-eslint/stylistic

Additional or changed versus effective: **14** rules.

- `@typescript-eslint/adjacent-overload-signatures`: preset ["error"]; effective null
- `@typescript-eslint/array-type`: preset ["error"]; effective null
- `@typescript-eslint/ban-tslint-comment`: preset ["error"]; effective null
- `@typescript-eslint/class-literal-property-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-generic-constructors`: preset ["error"]; effective null
- `@typescript-eslint/consistent-indexed-object-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-assertions`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-definitions`: preset ["error"]; effective null
- `@typescript-eslint/no-confusing-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-empty-function`: preset ["error"]; effective null
- `@typescript-eslint/no-inferrable-types`: preset ["error"]; effective null
- `@typescript-eslint/prefer-for-of`: preset ["error"]; effective null
- `@typescript-eslint/prefer-function-type`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective ["error",{"destructuring":"any","ignoreReadBeforeAssign":false}]

#### eslint-plugin-react-hooks/recommended

Additional or changed versus effective: **16** rules.

- `react-hooks/component-hook-factories`: preset ["error"]; effective null
- `react-hooks/config`: preset ["error"]; effective null
- `react-hooks/error-boundaries`: preset ["error"]; effective null
- `react-hooks/exhaustive-deps`: preset ["warn"]; effective ["error"]
- `react-hooks/gating`: preset ["error"]; effective null
- `react-hooks/globals`: preset ["error"]; effective null
- `react-hooks/immutability`: preset ["error"]; effective null
- `react-hooks/incompatible-library`: preset ["warn"]; effective null
- `react-hooks/preserve-manual-memoization`: preset ["error"]; effective null
- `react-hooks/purity`: preset ["error"]; effective null
- `react-hooks/refs`: preset ["error"]; effective null
- `react-hooks/set-state-in-effect`: preset ["error"]; effective null
- `react-hooks/set-state-in-render`: preset ["error"]; effective null
- `react-hooks/static-components`: preset ["error"]; effective null
- `react-hooks/unsupported-syntax`: preset ["warn"]; effective null
- `react-hooks/use-memo`: preset ["error"]; effective null

### infra/development (`infra/development/config.mjs`)

#### typescript-eslint/recommended

Additional or changed versus effective: **5** rules.

- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `no-var`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective null
- `prefer-rest-params`: preset ["error"]; effective null
- `prefer-spread`: preset ["error"]; effective null

#### typescript-eslint/recommendedTypeChecked

Additional or changed versus effective: **28** rules.

- `@typescript-eslint/await-thenable`: preset ["error"]; effective null
- `@typescript-eslint/no-array-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-base-to-string`: preset ["error"]; effective null
- `@typescript-eslint/no-duplicate-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-floating-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-for-in-array`: preset ["error"]; effective null
- `@typescript-eslint/no-implied-eval`: preset ["error"]; effective null
- `@typescript-eslint/no-misused-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-redundant-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-argument`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-assignment`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-call`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-enum-comparison`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-member-access`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-return`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-unary-minus`: preset ["error"]; effective null
- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `@typescript-eslint/only-throw-error`: preset ["error"]; effective null
- `@typescript-eslint/prefer-promise-reject-errors`: preset ["error"]; effective null
- `@typescript-eslint/require-await`: preset ["error"]; effective null
- `@typescript-eslint/restrict-plus-operands`: preset ["error"]; effective null
- `@typescript-eslint/restrict-template-expressions`: preset ["error"]; effective null
- `@typescript-eslint/unbound-method`: preset ["error"]; effective null
- `no-var`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective null
- `prefer-rest-params`: preset ["error"]; effective null
- `prefer-spread`: preset ["error"]; effective null

#### typescript-eslint/strictTypeChecked

Additional or changed versus effective: **55** rules.

- `@typescript-eslint/await-thenable`: preset ["error"]; effective null
- `@typescript-eslint/ban-ts-comment`: preset ["error",{"minimumDescriptionLength":10}]; effective ["error"]
- `@typescript-eslint/no-array-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-base-to-string`: preset ["error"]; effective null
- `@typescript-eslint/no-confusing-void-expression`: preset ["error"]; effective null
- `@typescript-eslint/no-deprecated`: preset ["error"]; effective null
- `@typescript-eslint/no-duplicate-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-dynamic-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-extraneous-class`: preset ["error"]; effective null
- `@typescript-eslint/no-floating-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-for-in-array`: preset ["error"]; effective null
- `@typescript-eslint/no-generated-empty-object-type`: preset ["error"]; effective null
- `@typescript-eslint/no-implied-eval`: preset ["error"]; effective null
- `@typescript-eslint/no-invalid-void-type`: preset ["error"]; effective null
- `@typescript-eslint/no-meaningless-void-operator`: preset ["error"]; effective null
- `@typescript-eslint/no-misused-promises`: preset ["error"]; effective null
- `@typescript-eslint/no-misused-spread`: preset ["error"]; effective null
- `@typescript-eslint/no-mixed-enums`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-asserted-nullish-coalescing`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-redundant-type-constituents`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-boolean-literal-compare`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-condition`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-template-expression`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-arguments`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-conversion`: preset ["error"]; effective null
- `@typescript-eslint/no-unnecessary-type-parameters`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-argument`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-assignment`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-call`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-enum-comparison`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-member-access`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-return`: preset ["error"]; effective null
- `@typescript-eslint/no-unsafe-unary-minus`: preset ["error"]; effective null
- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `@typescript-eslint/no-useless-constructor`: preset ["error"]; effective null
- `@typescript-eslint/no-useless-default-assignment`: preset ["error"]; effective null
- `@typescript-eslint/only-throw-error`: preset ["error"]; effective null
- `@typescript-eslint/prefer-literal-enum-member`: preset ["error"]; effective null
- … **15** more in JSON

#### typescript-eslint/stylisticTypeChecked

Additional or changed versus effective: **25** rules.

- `@typescript-eslint/adjacent-overload-signatures`: preset ["error"]; effective null
- `@typescript-eslint/array-type`: preset ["error"]; effective null
- `@typescript-eslint/ban-tslint-comment`: preset ["error"]; effective null
- `@typescript-eslint/class-literal-property-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-generic-constructors`: preset ["error"]; effective null
- `@typescript-eslint/consistent-indexed-object-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-assertions`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-definitions`: preset ["error"]; effective null
- `@typescript-eslint/dot-notation`: preset ["error"]; effective null
- `@typescript-eslint/no-confusing-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-empty-function`: preset ["error"]; effective null
- `@typescript-eslint/no-inferrable-types`: preset ["error"]; effective null
- `@typescript-eslint/non-nullable-type-assertion-style`: preset ["error"]; effective null
- `@typescript-eslint/prefer-find`: preset ["error"]; effective null
- `@typescript-eslint/prefer-for-of`: preset ["error"]; effective null
- `@typescript-eslint/prefer-function-type`: preset ["error"]; effective null
- `@typescript-eslint/prefer-includes`: preset ["error"]; effective null
- `@typescript-eslint/prefer-nullish-coalescing`: preset ["error"]; effective null
- `@typescript-eslint/prefer-optional-chain`: preset ["error"]; effective null
- `@typescript-eslint/prefer-regexp-exec`: preset ["error"]; effective null
- `@typescript-eslint/prefer-string-starts-ends-with`: preset ["error"]; effective null
- `no-var`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective null
- `prefer-rest-params`: preset ["error"]; effective null
- `prefer-spread`: preset ["error"]; effective null

#### typescript-eslint/strict

Additional or changed versus effective: **14** rules.

- `@typescript-eslint/ban-ts-comment`: preset ["error",{"minimumDescriptionLength":10}]; effective ["error"]
- `@typescript-eslint/no-dynamic-delete`: preset ["error"]; effective null
- `@typescript-eslint/no-extraneous-class`: preset ["error"]; effective null
- `@typescript-eslint/no-invalid-void-type`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-asserted-nullish-coalescing`: preset ["error"]; effective null
- `@typescript-eslint/no-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-unused-expressions`: preset ["error"]; effective ["error",{"allowShortCircuit":false,"allowTaggedTemplates":false,"allowTernary":false}]
- `@typescript-eslint/no-useless-constructor`: preset ["error"]; effective null
- `@typescript-eslint/prefer-literal-enum-member`: preset ["error"]; effective null
- `@typescript-eslint/unified-signatures`: preset ["error"]; effective null
- `no-var`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective null
- `prefer-rest-params`: preset ["error"]; effective null
- `prefer-spread`: preset ["error"]; effective null

#### typescript-eslint/stylistic

Additional or changed versus effective: **17** rules.

- `@typescript-eslint/adjacent-overload-signatures`: preset ["error"]; effective null
- `@typescript-eslint/array-type`: preset ["error"]; effective null
- `@typescript-eslint/ban-tslint-comment`: preset ["error"]; effective null
- `@typescript-eslint/class-literal-property-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-generic-constructors`: preset ["error"]; effective null
- `@typescript-eslint/consistent-indexed-object-style`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-assertions`: preset ["error"]; effective null
- `@typescript-eslint/consistent-type-definitions`: preset ["error"]; effective null
- `@typescript-eslint/no-confusing-non-null-assertion`: preset ["error"]; effective null
- `@typescript-eslint/no-empty-function`: preset ["error"]; effective null
- `@typescript-eslint/no-inferrable-types`: preset ["error"]; effective null
- `@typescript-eslint/prefer-for-of`: preset ["error"]; effective null
- `@typescript-eslint/prefer-function-type`: preset ["error"]; effective null
- `no-var`: preset ["error"]; effective null
- `prefer-const`: preset ["error"]; effective null
- `prefer-rest-params`: preset ["error"]; effective null
- `prefer-spread`: preset ["error"]; effective null

#### eslint-plugin-react-hooks/recommended

Additional or changed versus effective: **17** rules.

- `react-hooks/component-hook-factories`: preset ["error"]; effective null
- `react-hooks/config`: preset ["error"]; effective null
- `react-hooks/error-boundaries`: preset ["error"]; effective null
- `react-hooks/exhaustive-deps`: preset ["warn"]; effective null
- `react-hooks/gating`: preset ["error"]; effective null
- `react-hooks/globals`: preset ["error"]; effective null
- `react-hooks/immutability`: preset ["error"]; effective null
- `react-hooks/incompatible-library`: preset ["warn"]; effective null
- `react-hooks/preserve-manual-memoization`: preset ["error"]; effective null
- `react-hooks/purity`: preset ["error"]; effective null
- `react-hooks/refs`: preset ["error"]; effective null
- `react-hooks/rules-of-hooks`: preset ["error"]; effective null
- `react-hooks/set-state-in-effect`: preset ["error"]; effective null
- `react-hooks/set-state-in-render`: preset ["error"]; effective null
- `react-hooks/static-components`: preset ["error"]; effective null
- `react-hooks/unsupported-syntax`: preset ["warn"]; effective null
- `react-hooks/use-memo`: preset ["error"]; effective null
