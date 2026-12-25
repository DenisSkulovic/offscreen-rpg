import vitest from '@vitest/eslint-plugin';
import { builtinRules } from 'eslint/use-at-your-own-risk';
import importX from 'eslint-plugin-import-x';
import sql from 'eslint-plugin-sql';
import unicorn from 'eslint-plugin-unicorn';

// The written form of server code, held by lint: .agents/rules/{typescript,sql,testing}.md.
// Owner-controlled, like eslint.config.mjs, which spreads it.
//
// A message is read by a coding agent, and is the only instruction it has at that moment. So each
// one says what is wrong and what to write instead, and names the rule that gives the reason.

/** Units whose code has the whole form. Converting a unit adds its line; the list only grows. */
const CONVERTED = [
  'packages/commerce/entitlements',
  'packages/commerce/pricing',
  'packages/foundation/cache',
];
const under = (...patterns) =>
  CONVERTED.flatMap((unit) => patterns.map((pattern) => `${unit}/${pattern}`));
const SPECS = ['src/**/*.spec.ts', 'test/public/**/*.test.ts'];

const refuse = (selector, message) => ({ selector, message });

// typescript.md
const EXPORTED_TYPE =
  'ExportNamedDeclaration[declaration.type=/^TS(InterfaceDeclaration|TypeAliasDeclaration)$/]';
const LOCAL_TYPE = ':matches(TSInterfaceDeclaration, TSTypeAliasDeclaration)';
const CONSTANT =
  ":matches(VariableDeclaration, ExportNamedDeclaration[declaration.type='VariableDeclaration'])";
const CODE =
  ':matches(ClassDeclaration, FunctionDeclaration, ExportNamedDeclaration[declaration.type=/^(Class|Function)Declaration$/])';
const NOTHING =
  ":matches([argument=null], [argument.type='Identifier'][argument.name='undefined'], [argument.raw='null'], [argument.type='ArrayExpression'][argument.elements.length=0])";
const FILE_FORM = [
  refuse(
    `Program > ${LOCAL_TYPE} ~ ${EXPORTED_TYPE}`,
    'An exported type stands above the local types: move it up (typescript.md: the order of a file).',
  ),
  refuse(
    `Program > :matches(${CONSTANT}, ${CODE}) ~ :matches(${EXPORTED_TYPE}, ${LOCAL_TYPE})`,
    'A type stands above every constant, class and function: move it up (typescript.md: the order of a file).',
  ),
  refuse(
    `Program > ${CODE} ~ ${CONSTANT}`,
    'A constant stands above the class and the functions: move it up (typescript.md: the order of a file).',
  ),
  refuse(
    "Program > FunctionDeclaration ~ ExportNamedDeclaration[declaration.type='FunctionDeclaration']",
    'Exported functions come first, then the private ones in the order they are called (typescript.md: the order of a file).',
  ),
  refuse(
    'TSInterfaceBody > TSPropertySignature[readonly!=true]',
    'Write `readonly` before this member: a shape that is passed around is never changed in place (typescript.md: types).',
  ),
  refuse(
    "TSTypeAliasDeclaration > TSTypeReference[typeName.name='Readonly'] > TSTypeParameterInstantiation > TSTypeLiteral",
    'Write an `interface` with `readonly` members, not `Readonly<{ … }>` (typescript.md: types).',
  ),
  refuse(
    ':matches(MethodDefinition[key.name=/^find/], FunctionDeclaration[id.name=/^find/]) TSTypeAnnotation.returnType TSNullKeyword',
    '`find…` answers `undefined` when there is nothing, never `null` (typescript.md: the first word of a function).',
  ),
  refuse(
    ":matches(MethodDefinition[kind='method'][key.name=/^(get|fetch|load|retrieve|lookup|query)([A-Z]|$)/], FunctionDeclaration[id.name=/^(get|fetch|load|retrieve|lookup|query)([A-Z]|$)/])",
    'Say what happens when the thing is missing: `find…` answers undefined, `read…` throws, `list…` answers none, one or many (typescript.md: the first word of a function).',
  ),
  refuse(
    "CallExpression[callee.object.property.name='logger'] > TemplateLiteral[expressions.length>0]",
    "Put the values into fields and keep the message fixed: logger.warn({ id }, 'what happened') (typescript.md: logging).",
  ),
  refuse(
    "NewExpression[callee.name='Promise'] CallExpression[callee.name='setTimeout']",
    'Wait with `setTimeout` of node:timers/promises and the caller’s signal (typescript.md: time and waiting).',
  ),
  refuse(
    `CatchClause ReturnStatement${NOTHING}`,
    'Do not answer a failure with nothing: the caller takes it for "there is none". Let the error rise, or return a named outcome (typescript.md: errors).',
  ),
  refuse(
    "CallExpression[callee.property.name='catch'] > ArrowFunctionExpression:matches([body.type='Identifier'][body.name='undefined'], [body.raw='null'], [body.type='ArrayExpression'], [body.type='BlockStatement'][body.body.length=0])",
    'Do not drop an error: handle it where it can be answered, or let it rise (typescript.md: errors).',
  ),
];
const NAMED_FUNCTION = refuse(
  ":matches(Program, ExportNamedDeclaration) > VariableDeclaration > VariableDeclarator[init.type='ArrowFunctionExpression']",
  'Write a `function` declaration with its return type; an arrow is for a callback or a local closure (typescript.md: functions).',
);
const ERROR_CLASS_PLACE = refuse(
  'ClassDeclaration[superClass.name=/Error$/]',
  'An error class stands in a `*.errors.ts` file (typescript.md: errors).',
);
const NO_HIDDEN_CLOCK = [
  refuse(
    ":matches(NewExpression[callee.name='Date'][arguments.length=0], CallExpression[callee.object.name='Date'][callee.property.name='now'])",
    'Take the time from outside: a rule receives `now`, a service its `Clock` (typescript.md: time and waiting).',
  ),
  refuse(
    ":matches(CallExpression[callee.object.name='Math'][callee.property.name='random'], CallExpression[callee.name=/^(randomUUID|randomBytes)$/])",
    'A rule is a calculation: take the random value as an argument (typescript.md: time and waiting).',
  ),
];

// sql.md. `sql/format` lays a statement out; these hold the words, also in a fragment on one line.
const KEYWORDS =
  'select|from|where|and|or|not|null|is|in|exists|insert|into|values|update|set|delete|returning|join|inner|left|on|as|order|group|by|having|limit|union|all|distinct|with|case|when|then|else|end|conflict|do|nothing|asc|desc|for';
const SQL_TEXT = "TaggedTemplateExpression[tag.name='sql'] TemplateElement";
const inSql = (pattern) => `${SQL_TEXT}[value.raw=/${pattern}/]`;
const SQL_FORM = [
  refuse(
    inSql(String.raw`(^|[\s(])(${KEYWORDS})(?=[\s),]|$)`),
    'SQL keywords are UPPERCASE: SELECT, AND, IS NULL (sql.md: words). `eslint --fix` corrects whole statements.',
  ),
  refuse(
    ':matches(TaggedTemplateExpression[tag.name="sql"] > TemplateLiteral, CallExpression[callee.property.name="query"] > TemplateLiteral)[quasis.0.value.raw=/^[^\\S\\n]*(SELECT|INSERT|UPDATE|DELETE|WITH)\\s/i]',
    'A whole statement starts on the line after the backtick, one clause a line; then run `eslint --fix` (sql.md: layout).',
  ),
  refuse(
    "CallExpression[callee.property.name='query'] > Literal[value=/^\\s*(SELECT|INSERT|UPDATE|DELETE|WITH)\\s/i]",
    'SQL is written in backticks, never in quotes (sql.md: layout).',
  ),
  refuse(
    inSql(String.raw`(?<!(INNER|LEFT|CROSS|FULL|OUTER)\s)\bJOIN\b`),
    'A join says its type: INNER JOIN, LEFT JOIN or CROSS JOIN (sql.md: words).',
  ),
  refuse(
    inSql(String.raw`\bAS\s+[a-z]\d?(?=[\s,)]|$)`),
    'An alias says what its rows are, never one letter: `usage_day AS spent` (sql.md: words).',
  ),
  refuse(
    inSql(String.raw`\bNOT\s+IN\s*\(\s*SELECT\b`),
    'Use NOT EXISTS: one NULL in the list makes NOT IN return nothing (sql.md: shape).',
  ),
  refuse(
    inSql(String.raw`\b(BETWEEN|OFFSET)\b`),
    'Write a range as `>= start AND < end`, and the next page as a comparison of rows; never BETWEEN or OFFSET (sql.md: shape).',
  ),
];

// testing.md, "The form of a test file"
const CASE = 'CallExpression[callee.name="test"]';
const EACH_CASE =
  'CallExpression[callee.callee.object.name="test"][callee.callee.property.name="each"]';
const CASES = `:matches(${CASE}, ${EACH_CASE})`;
const SPEC_FORM = [
  refuse(
    `Program > ExpressionStatement:has(> ${CASES}) ~ :not(ExpressionStatement)`,
    'Nothing but cases follows the first case: move this above it (testing.md: the form of a test file).',
  ),
  refuse(
    `:matches(ForStatement, ForOfStatement, ForInStatement, WhileStatement, CallExpression[callee.property.name="forEach"]) ${CASES}`,
    'Write the variants as rows of one `test.each([{ … }])`, with the field that differs in its title (testing.md: cases).',
  ),
  refuse(
    `${CASES} > ArrowFunctionExpression > BlockStatement > :matches(ForStatement, ForOfStatement, ForInStatement, WhileStatement, TryStatement, SwitchStatement, IfStatement)`,
    'A case has no loop, branch or try: use `test.each` for variants, and `rejects.toThrow` for a failure (testing.md: cases).',
  ),
  refuse(
    "CallExpression[callee.property.name='toBe'][arguments.0.type='Literal'][arguments.0.raw=/^(true|false)$/] > MemberExpression > CallExpression[callee.name='expect'] > :matches(BinaryExpression, LogicalExpression, UnaryExpression, CallExpression[callee.property.name=/^(includes|some|every|startsWith|endsWith|test)$/])",
    'Compare the value itself, so that a failure shows it: toBe, toContain, toMatch or toStrictEqual (testing.md: assertions).',
  ),
  refuse(
    "CallExpression[callee.object.name='vi'][callee.property.name=/^(mock|doMock)$/]",
    'Pass a stand-in through the constructor; a module is never replaced (testing.md: stand-ins).',
  ),
  refuse(
    "CallExpression[callee.object.name='vi'][callee.property.name='useRealTimers']",
    'The shared setup restores the timers after each case: delete this line (testing.md: time).',
  ),
  refuse(
    'TSAsExpression:not([typeAnnotation.typeName.name="const"]):not([typeAnnotation.type="TSUnknownKeyword"])',
    'No type assertion makes a stand-in fit: give the constructor a narrow type its shape satisfies (testing.md: stand-ins).',
  ),
];
const NO_CHANCE = refuse(
  ":matches(NewExpression[callee.name='Date'][arguments.length=0], CallExpression[callee.object.name='Date'][callee.property.name='now'], CallExpression[callee.object.name='Math'][callee.property.name='random'], CallExpression[callee.name=/^(randomUUID|randomBytes)$/])",
  'A unit test has no clock and no chance: write a constant (testing.md: time, identifiers and stand-ins).',
);

const restrictedSyntax = builtinRules.get('no-restricted-syntax');
/** The core rule under names of its own: a later `no-restricted-syntax` would replace an earlier one. */
const offscreenServer = {
  rules: {
    'file-form': restrictedSyntax,
    'error-place': restrictedSyntax,
    'named-function': restrictedSyntax,
    'hidden-clock': restrictedSyntax,
    'sql-form': restrictedSyntax,
    'spec-form': restrictedSyntax,
    'spec-chance': restrictedSyntax,
  },
};

const PLUGINS = {
  'offscreen-server': offscreenServer,
  sql,
  vitest,
  unicorn,
  'import-x': importX,
};

export default [
  {
    name: 'offscreen/server-form',
    files: under('src/**/*.ts'),
    ignores: ['**/*.spec.ts'],
    plugins: PLUGINS,
    rules: {
      'offscreen-server/file-form': ['error', ...FILE_FORM],
      '@typescript-eslint/member-ordering': [
        'error',
        {
          default: [
            'signature',
            'field',
            'constructor',
            'public-method',
            'protected-method',
            'private-method',
          ],
        },
      ],
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      // A callback may pass a promise on; a function or method is `async`.
      '@typescript-eslint/promise-function-async': [
        'error',
        { checkArrowFunctions: false },
      ],
      '@typescript-eslint/method-signature-style': ['error', 'property'],
      '@typescript-eslint/prefer-readonly': 'error',
      '@typescript-eslint/explicit-member-accessibility': [
        'error',
        { accessibility: 'no-public' },
      ],
      '@typescript-eslint/switch-exhaustiveness-check': [
        'error',
        {
          considerDefaultExhaustiveForUnions: false,
          requireDefaultForNonUnion: true,
        },
      ],
      'no-console': 'error',
      'no-param-reassign': 'error',
      'unicorn/custom-error-definition': 'error',
      'unicorn/catch-error-name': 'error',
      'unicorn/error-message': 'error',
      'unicorn/prefer-type-error': 'error',
      'no-restricted-properties': [
        'error',
        {
          object: 'process',
          property: 'env',
          message:
            'Only a program’s entry reads process.env: take the setting as an argument (typescript.md: imports and exports).',
        },
      ],
    },
  },
  {
    files: under('src/**/*.ts'),
    ignores: ['**/*.spec.ts', '**/*.errors.ts'],
    plugins: PLUGINS,
    rules: { 'offscreen-server/error-place': ['error', ERROR_CLASS_PLACE] },
  },
  {
    files: under('src/**/*.{rules,service,mapper}.ts'),
    plugins: PLUGINS,
    rules: { 'offscreen-server/hidden-clock': ['error', ...NO_HIDDEN_CLOCK] },
  },
  {
    // Source and tests alike.
    name: 'offscreen/server-lines',
    files: under('{src,test}/**/*.ts'),
    plugins: PLUGINS,
    rules: {
      'offscreen-server/named-function': ['error', NAMED_FUNCTION],
      '@typescript-eslint/return-await': ['error', 'always'],
      '@typescript-eslint/consistent-type-exports': 'error',
      '@typescript-eslint/strict-boolean-expressions': [
        'error',
        { allowString: false, allowNumber: false, allowNullableObject: true },
      ],
      'import-x/consistent-type-specifier-style': ['error', 'prefer-top-level'],
      'unicorn/numeric-separators-style': 'error',
      'unicorn/prefer-node-protocol': 'error',
      'unicorn/throw-new-error': 'error',
      'unicorn/prefer-optional-catch-binding': 'error',
      'default-param-last': 'error',
      'no-else-return': ['error', { allowElseIf: false }],
      'no-warning-comments': 'error',
      'object-shorthand': 'error',
      eqeqeq: 'error',
    },
  },
  {
    // A table declaration is converted with the one migration of all of them (RS-02).
    name: 'offscreen/sql',
    files: under('{src,test}/**/*.ts'),
    ignores: ['**/*.table.ts'],
    plugins: PLUGINS,
    rules: {
      'offscreen-server/sql-form': ['error', ...SQL_FORM],
      'sql/format': [
        'error',
        { ignoreInline: true, ignoreTagless: false },
        {
          language: 'postgresql',
          keywordCase: 'upper',
          dataTypeCase: 'lower',
          functionCase: 'lower',
        },
      ],
    },
  },
  {
    name: 'offscreen/spec-form',
    files: under(...SPECS),
    plugins: PLUGINS,
    rules: {
      'offscreen-server/spec-form': ['error', ...SPEC_FORM],
      'offscreen-server/spec-chance': ['error', NO_CHANCE],
      'max-lines': ['error', { max: 400 }],
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'vitest',
              importNames: [
                'it',
                'describe',
                'suite',
                'assert',
                'beforeEach',
                'beforeAll',
                'afterEach',
                'afterAll',
              ],
              message:
                'A unit spec uses `test` and `expect` only: one file has one subject, and each case calls `setup` itself (testing.md: cases).',
            },
            ...['node:assert', 'node:assert/strict', 'node:test'].map(
              (name) => ({
                name,
                message:
                  '`expect` of vitest is the one assertion library (testing.md: assertions).',
              }),
            ),
          ],
          patterns: [
            {
              group: ['**/dist/**'],
              message: 'Import the source file, never its build.',
            },
          ],
        },
      ],
      'vitest/valid-title': [
        'error',
        {
          mustMatch: {
            test: [
              String.raw`^(?:[A-Z]{2,5}-\d+ )+[^\s:]`,
              'A title is the statement IDs, then the behavior: "ENT-6 a grant gets the next version" (testing.md: cases).',
            ],
          },
        },
      ],
      'vitest/no-restricted-matchers': [
        'error',
        {
          toEqual: 'Use toStrictEqual: toEqual accepts a missing field.',
          toMatchSnapshot: 'Write the expected value out.',
          toMatchInlineSnapshot: 'Write the expected value out.',
          toBeTruthy: 'Compare the value itself.',
          toBeFalsy: 'Compare the value itself.',
        },
      ],
      'vitest/valid-expect': 'error',
      'vitest/expect-expect': [
        'error',
        { assertFunctionNames: ['expect*', 'expect.**'] },
      ],
      'vitest/require-to-throw-message': 'error',
      'vitest/no-conditional-in-test': 'error',
      'vitest/no-conditional-expect': 'error',
      'vitest/no-identical-title': 'error',
      'vitest/no-focused-tests': 'error',
      'vitest/no-disabled-tests': 'error',
      'vitest/no-commented-out-tests': 'error',
    },
  },
];
