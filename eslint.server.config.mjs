import vitest from '@vitest/eslint-plugin';
import { builtinRules } from 'eslint/use-at-your-own-risk';
import importX from 'eslint-plugin-import-x';
import sonarjs from 'eslint-plugin-sonarjs';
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
  'packages/foundation/config',
  'packages/foundation/db',
  'packages/foundation/object-storage',
  'packages/foundation/observability',
  'packages/foundation/temporal-payloads',
  'packages/foundation/text-versioning',
];
/** Every server unit, converted or not. */
const SERVER_CODE = [
  'apps/{api,worker}/**/*.ts',
  'packages/{ai,commerce,domain,foundation,platform}/**/*.ts',
  'tools/**/*.ts',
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
/** `undefined`, `null` or `[]` as the `field` of a node. */
const nothing = (field) =>
  `[${field}.type='Identifier'][${field}.name='undefined'], [${field}.type='Literal'][${field}.raw='null'], [${field}.type='ArrayExpression'][${field}.elements.length=0]`;
const FIND =
  'MethodDefinition[key.name=/^find/], FunctionDeclaration[id.name=/^find/], TSPropertySignature[key.name=/^find/]';
/** `null` as an answer itself, not inside the thing that is answered. */
const FIND_ANSWERS_NULL = [
  'TSTypeAnnotation.returnType > TSUnionType > TSNullKeyword',
  "TSTypeAnnotation.returnType > TSTypeReference[typeName.name='Promise'] > TSTypeParameterInstantiation > TSUnionType > TSNullKeyword",
]
  .map((answer) => `:matches(${FIND}) ${answer}`)
  .join(', ');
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
    'Program > FunctionDeclaration ~ :matches(ClassDeclaration, ExportNamedDeclaration[declaration.type=/^(Class|Function)Declaration$/])',
    'The class or the exported functions come first, then the private ones in the order they are called (typescript.md: the order of a file).',
  ),
  refuse(
    ':matches(TSInterfaceBody, TSTypeLiteral) > TSPropertySignature[readonly!=true]',
    'Write `readonly` before this member: a shape that is passed around is never changed in place (typescript.md: types).',
  ),
  refuse(
    'TSPropertySignature > TSTypeAnnotation :matches(TSArrayType:not(TSTypeOperator[operator="readonly"] > TSArrayType))',
    'Write `readonly Item[]`: a list that is passed around is never changed in place (typescript.md: types).',
  ),
  refuse(
    "TSTypeAliasDeclaration > TSTypeReference[typeName.name='Readonly'] > TSTypeParameterInstantiation > TSTypeLiteral",
    'Write an `interface` with `readonly` members, not `Readonly<{ … }>` (typescript.md: types).',
  ),
  refuse(
    FIND_ANSWERS_NULL,
    '`find…` answers `undefined` when there is nothing, never `null` (typescript.md: the first word of a function).',
  ),
  refuse(
    ":matches(MethodDefinition[kind='method'][key.name=/^(get|fetch|load|retrieve|lookup|query)[A-Z]/], FunctionDeclaration[id.name=/^(get|fetch|load|retrieve|lookup|query)([A-Z]|$)/])",
    'Say what happens when the thing is missing: `find…` answers undefined, `read…` throws, `list…` answers none, one or many (typescript.md: the first word of a function).',
  ),
  refuse(
    `CallExpression:matches([callee.object.name='logger'], [callee.object.property.name='logger']) > :matches(TemplateLiteral[expressions.length>0], BinaryExpression)`,
    "Put the values into fields and keep the message fixed: logger.warn({ id }, 'what happened') (typescript.md: logging).",
  ),
  refuse(
    "NewExpression[callee.name='Promise'] :matches(ExpressionStatement, ArrowFunctionExpression) > CallExpression[callee.name='setTimeout']",
    'Wait with `setTimeout` of node:timers/promises and the caller’s signal (typescript.md: time and waiting).',
  ),
  refuse(
    `CatchClause > BlockStatement > ReturnStatement:matches(${nothing('argument')})`,
    'Do not answer a failure with nothing: the caller takes it for "there is none". Let the error rise, or return a named outcome (typescript.md: errors).',
  ),
  ...[
    "[callee.property.name='catch'] > .arguments",
    "[callee.property.name='then'] > .arguments:nth-child(2)",
  ].map((handler) =>
    refuse(
      `CallExpression${handler}:matches(${nothing('body')}, [body.type='BlockStatement'][body.body.length=0], [body.callee.object.name='Promise'][body.callee.property.name='resolve'], [body.body.0.type='ReturnStatement']:matches(${nothing('body.body.0.argument')}))`,
      'Do not drop an error: handle it where it can be answered, or let it rise (typescript.md: errors).',
    ),
  ),
];
const NAMED_FUNCTION = refuse(
  ':matches(Program, ExportNamedDeclaration) > VariableDeclaration > VariableDeclarator[init.type=/^(Arrow)?FunctionExpression$/]',
  'Write a `function` declaration with its return type; an arrow is for a callback or a local closure (typescript.md: functions).',
);
const ERROR_CLASS_PLACE = refuse(
  'ClassDeclaration[superClass.name=/Error$/]',
  'An error class stands in a `*.errors.ts` file (typescript.md: errors).',
);
const CLOCK =
  ":matches(NewExpression[callee.name='Date'][arguments.length=0], CallExpression:matches([callee.object.name='Date'], [callee.object.property.name='Date'])[callee.property.name='now'])";
const CHANCE =
  "CallExpression:matches([callee.object.name='Math'][callee.property.name='random'], [callee.name=/^(randomUUID|randomBytes)$/], [callee.property.name=/^(randomUUID|randomBytes|getRandomValues)$/])";
const NO_HIDDEN_CLOCK = [
  refuse(
    CLOCK,
    'Take the time from outside: a rule receives `now`, a service its `Clock` (typescript.md: time and waiting).',
  ),
];
const NO_HIDDEN_CHANCE = refuse(
  CHANCE,
  'A rule is a calculation: take the random value as an argument (typescript.md: time and waiting).',
);

// sql.md. `sql/format` lays a statement out; `sql-words` holds its words, also in a fragment.
// The formatter is not given the words: it would write `uuid[]` as `UUID[]`.
const KEYWORDS =
  /(?<![\w."$])(?:select|from|where|and|or|not|null|is|in|exists|insert|into|values|update|set|delete|returning|join|inner|left|cross|on|as|order|group|by|having|limit|offset|between|union|all|distinct|with(?!\s+(?:time|timezone)\b)|case|when|then|else|end|conflict|do|nothing|asc|desc|for|over|partition|filter|at time zone)(?![\w"(])|(?<![\w."$])(?:in|values|exists|and|or|not|over|filter|as|on|any)(?=\()/giu;
const TYPES =
  /\b(?:UUID|TEXT|BIGINT|INTEGER|INT|BOOLEAN|JSONB?|TIMESTAMPTZ|NUMERIC)\b/gu;
const WORDS = [
  {
    pattern: KEYWORDS,
    right: (word) => word.toUpperCase(),
    message:
      'SQL keywords are UPPERCASE: SELECT, AND, IS NULL (sql.md: words).',
  },
  {
    pattern: TYPES,
    right: (word) => word.toLowerCase(),
    message: 'SQL types are lowercase: uuid, bigint[] (sql.md: words).',
  },
  {
    pattern: /(?<!\b(?:INNER|LEFT|CROSS|FULL|OUTER)\s+)\bJOIN\b/gu,
    message:
      'A join says its type: INNER JOIN, LEFT JOIN or CROSS JOIN (sql.md: words).',
  },
  {
    pattern: /\bAS\s+[a-z]\d?(?=[\s,)]|$)/gu,
    message:
      'An alias says what its rows are, never one letter: `usage_day AS spent` (sql.md: words).',
  },
  {
    pattern: /\bNOT\s+IN\s*\(\s*SELECT\b/gu,
    message:
      'Use NOT EXISTS: one NULL in the list makes NOT IN return nothing (sql.md: shape).',
  },
  {
    pattern: /(?<!\b(?:ROWS|RANGE|GROUPS)\s+)\bBETWEEN\b|\bOFFSET\b/giu,
    message:
      'Write a range as `>= start AND < end`, and the next page as a comparison of rows; never BETWEEN or OFFSET (sql.md: shape).',
  },
  {
    pattern: /^[^\S\n]*(?:SELECT|INSERT|UPDATE|DELETE|WITH)\s/giu,
    message:
      'A whole statement starts on the line after the backtick, one clause a line; then run `eslint --fix` (sql.md: layout).',
  },
];
// Comments, `$tag$…$tag$`, `E'…'` with its escapes (doubled in a template), '…' and "…".
const QUOTED =
  /--[^\n]*|\/\*[^]*?\*\/|(\$\w*\$)[^]*?\1|\bE'(?:\\\\[^]|''|[^'])*'|'(?:[^']|'')*'|"[^"\n]*"/giu;
const blank = (text) => text.replaceAll(/[^\n]/gu, ' ');

/** The SQL of a template with its values, comments, quoted text and quoted names blanked, each word in its place. */
function toBareSql(template, source) {
  const start = template.range[0] + 1;
  let text = source.text.slice(start, template.range[1] - 1);
  for (const { range } of template.expressions) {
    const [from, to] = range.map((place) => place - start);
    text = text.slice(0, from) + blank(text.slice(from, to)) + text.slice(to);
  }
  return text.replaceAll(QUOTED, blank);
}

const sqlWords = {
  meta: { type: 'problem', fixable: 'code', schema: [] },
  create(context) {
    function check(template) {
      const text = toBareSql(template, context.sourceCode);
      const start = template.range[0] + 1;
      for (const { pattern, right, message } of WORDS) {
        for (const { 0: word, index } of text.matchAll(pattern)) {
          const written = right?.(word);
          if (written === word) {
            continue;
          }
          const range = [start + index, start + index + word.length];
          context.report({
            loc: {
              start: context.sourceCode.getLocFromIndex(range[0]),
              end: context.sourceCode.getLocFromIndex(range[1]),
            },
            message,
            fix:
              written === undefined
                ? undefined
                : (fixer) => fixer.replaceTextRange(range, written),
          });
        }
      }
    }
    return {
      'TaggedTemplateExpression[tag.name="sql"] > TemplateLiteral': check,
      'CallExpression[callee.property.name="query"] > TemplateLiteral[quasis.0.value.raw=/^\\s*(--.*\\s+)*(SELECT|INSERT|UPDATE|DELETE|WITH)\\s/i]':
        check,
      'CallExpression[callee.property.name="query"] > Literal[value=/^\\s*(SELECT|INSERT|UPDATE|DELETE|WITH)\\s/i]':
        (node) => {
          context.report({
            node,
            message:
              'SQL is written in backticks, never in quotes (sql.md: layout).',
          });
        },
    };
  },
};

// testing.md, "The form of a test file"
const CASE = 'CallExpression[callee.name="test"]';
const EACH_CASE =
  'CallExpression[callee.callee.object.name="test"][callee.callee.property.name="each"]';
const CASES = `:matches(${CASE}, ${EACH_CASE})`;
const SPEC_FORM = [
  refuse(
    'CallExpression > MemberExpression.callee[object.name="test"][property.name!=/^(each|todo)$/]',
    'A case is `test` or `test.each`, and always runs; `test.todo` is for a statement not built yet (testing.md: cases).',
  ),
  refuse(
    `Program > ExpressionStatement:has(> ${CASES}) ~ :not(ExpressionStatement)`,
    'Nothing but cases follows the first case: move this above it (testing.md: the form of a test file).',
  ),
  refuse(
    `:matches(ForStatement, ForOfStatement, ForInStatement, WhileStatement, CallExpression[callee.property.name="forEach"]) ${CASES}`,
    'Write the variants as rows of one `test.each([{ … }])`, with the field that differs in its title (testing.md: cases).',
  ),
  refuse(
    `${CASES} > ArrowFunctionExpression > BlockStatement > :matches(ForStatement, ForOfStatement, ForInStatement, WhileStatement, TryStatement)`,
    'A case has no loop and no try: use `test.each` for variants, and `rejects.toThrow` for a failure (testing.md: cases).',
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
  `:matches(${CLOCK}, ${CHANCE})`,
  'A unit test has no clock and no chance: write a constant (testing.md: time, identifiers and stand-ins).',
);

// Mistakes that are wrong in any form, so these hold in every server unit.
const WHOLE_TABLE = [
  "CallExpression[callee.object.name=/^(db|tx|savepoint)$/][callee.property.name='delete'][arguments.0.type!='Literal']",
  "CallExpression[callee.property.name='set'][callee.object.callee.property.name='update']",
];
const MISTAKES = [
  ...WHOLE_TABLE.flatMap((write) => [
    `:matches(AwaitExpression, ReturnStatement) > ${write}`,
    `MemberExpression[property.name='returning'] > ${write}`,
  ]).map((write) =>
    refuse(
      write,
      'This deletes or changes every row of the table: add `.where(…)`.',
    ),
  ),
  refuse(
    "CallExpression[callee.name='fetch']:matches([arguments.length=1][arguments.0.name!='request'], [arguments.1.type='ObjectExpression']:not(:has(Property[key.name='signal'])):not(:has(SpreadElement)))",
    'A call to another system has a deadline: pass `signal: AbortSignal.timeout(ms)`, joined to the caller’s signal (stack-server.md).',
  ),
];
const on = (plugin, names) =>
  Object.fromEntries(names.map((name) => [`${plugin}/${name}`, 'error']));

const restrictedSyntax = builtinRules.get('no-restricted-syntax');
/** The core rule under names of its own: a later `no-restricted-syntax` would replace an earlier one. */
const offscreenServer = {
  rules: {
    'file-form': restrictedSyntax,
    'error-place': restrictedSyntax,
    'named-function': restrictedSyntax,
    'hidden-clock': restrictedSyntax,
    mistakes: restrictedSyntax,
    'sql-words': sqlWords,
    'spec-form': restrictedSyntax,
    'spec-chance': restrictedSyntax,
  },
};

const PLUGINS = {
  'offscreen-server': offscreenServer,
  sql,
  vitest,
  sonarjs,
  unicorn,
  'import-x': importX,
};

export default [
  {
    name: 'offscreen/server-mistakes',
    files: SERVER_CODE,
    plugins: PLUGINS,
    rules: {
      'array-callback-return': 'error',
      'no-constructor-return': 'error',
      'no-self-compare': 'error',
      'no-template-curly-in-string': 'error',
      'no-unmodified-loop-condition': 'error',
      'no-unreachable-loop': 'error',
      'import-x/no-mutable-exports': 'error',
      'import-x/no-relative-packages': 'error',
      ...on('unicorn', [
        'no-accessor-recursion',
        'no-array-fill-with-reference-type',
        'no-async-promise-finally',
        'no-await-in-promise-methods',
        'no-duplicate-set-values',
        'no-invalid-argument-count',
        'no-invalid-fetch-options',
        'no-mismatched-map-key',
        'no-misrefactored-assignment',
        'no-multiple-promise-resolver-calls',
        'no-static-only-class',
        'no-thenable',
        'no-unnecessary-await',
        'no-useless-promise-resolve-reject',
        'prefer-abort-signal-any',
        'prefer-abort-signal-timeout',
      ]),
      ...on('sonarjs', [
        'arguments-order',
        'no-all-duplicated-branches',
        'no-collection-size-mischeck',
        'no-commented-code',
        'no-dead-store',
        'no-duplicated-branches',
        'no-element-overwrite',
        'no-empty-collection',
        'no-identical-conditions',
        'no-identical-expressions',
        'no-ignored-return',
        'no-unthrown-error',
        'no-unused-collection',
        'slow-regex',
      ]),
    },
  },
  {
    files: SERVER_CODE,
    ignores: ['**/*.{spec,integration,e2e,test}.ts', '**/{test,testing}/**'],
    plugins: PLUGINS,
    rules: {
      'offscreen-server/mistakes': ['error', ...MISTAKES],
      '@typescript-eslint/require-array-sort-compare': 'error',
    },
  },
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
      'no-param-reassign': 'error',
      'unicorn/catch-error-name': 'error',
      'unicorn/error-message': 'error',
      'unicorn/prefer-type-error': 'error',
    },
  },
  {
    // The entry of a program reads its environment and may write before a logger exists.
    files: under('src/**/*.ts'),
    ignores: ['**/*.spec.ts', '**/*.entry.ts'],
    rules: {
      'no-console': 'error',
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
    files: under('src/**/*.{service,mapper}.ts'),
    plugins: PLUGINS,
    rules: { 'offscreen-server/hidden-clock': ['error', ...NO_HIDDEN_CLOCK] },
  },
  {
    files: under('src/**/*.rules.ts'),
    plugins: PLUGINS,
    rules: {
      'offscreen-server/hidden-clock': [
        'error',
        ...NO_HIDDEN_CLOCK,
        NO_HIDDEN_CHANCE,
      ],
    },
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
      'offscreen-server/sql-words': 'error',
      'sql/format': [
        'error',
        { ignoreInline: true, ignoreTagless: false },
        {
          language: 'postgresql',
          keywordCase: 'preserve',
          dataTypeCase: 'preserve',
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
