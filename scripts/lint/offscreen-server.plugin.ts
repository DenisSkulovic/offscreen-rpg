// Our rules for server code, as an Oxlint plugin; oxlint.server.config.ts sets them.
import { builtinRules } from 'eslint/use-at-your-own-risk';
import type { AST, Rule, SourceCode } from 'eslint';

interface Word {
  readonly pattern: RegExp;
  readonly message: string;
  /** The word as it is written; without it lint cannot correct the text. */
  readonly right?: (word: string) => string;
}
type Place = [start: number, end: number];
type TemplateLiteral = Extract<Rule.Node, { type: 'TemplateLiteral' }>;
type Node = Rule.Node | TemplateLiteral['expressions'][number];

// sql.md. `sql/format` lays a statement out; `sql-words` holds its words, also in a fragment.
// The formatter is not given the words: it would write `uuid[]` as `UUID[]`.
const KEYWORDS =
  /(?<![\w."$])(?:select|from|where|and|or|not|null|is|in|exists|insert|into|values|update|set|delete|returning|join|inner|left|cross|on|as|order|group|by|having|limit|offset|between|union|all|distinct|with(?!\s+(?:time|timezone)\b)|case|when|then|else|end|conflict|do|nothing|asc|desc|for|over|partition|filter|at time zone)(?![\w"(])|(?<![\w."$])(?:in|values|exists|and|or|not|over|filter|as|on|any)(?=\()/giu;
const TYPES =
  /\b(?:UUID|TEXT|BIGINT|INTEGER|INT|BOOLEAN|JSONB?|TIMESTAMPTZ|NUMERIC)\b/gu;
const WORDS: readonly Word[] = [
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
      'A whole statement starts on the line after the backtick, one clause a line; then run `pnpm lint:file --fix <file>` (sql.md: layout).',
  },
];
// Comments, `$tag$…$tag$`, `E'…'` with its escapes (doubled in a template), '…' and "…".
const QUOTED =
  /--[^\n]*|\/\*[^]*?\*\/|(\$\w*\$)[^]*?\1|\bE'(?:\\\\[^]|''|[^'])*'|'(?:[^']|'')*'|"[^"\n]*"/giu;
function blank(text: string): string {
  return text.replaceAll(/[^\n]/gu, ' ');
}

function toPlace(node: Node): Place {
  if (!node.range) {
    throw new Error('The parser gave a node no place.');
  }
  return node.range;
}

/** The SQL of a template with its values, comments, quoted text and quoted names blanked, each word in its place. */
function toBareSql(template: TemplateLiteral, source: SourceCode): string {
  const [opening, closing] = toPlace(template);
  const start = opening + 1;
  let text = source.text.slice(start, closing - 1);
  for (const value of template.expressions) {
    const [from, to] = toPlace(value);
    text =
      text.slice(0, from - start) +
      blank(text.slice(from - start, to - start)) +
      text.slice(to - start);
  }
  return text.replaceAll(QUOTED, (quoted) => blank(quoted));
}

const sqlWords: Rule.RuleModule = {
  meta: { type: 'problem', fixable: 'code', schema: [] },
  create(context) {
    function check(template: TemplateLiteral): void {
      const text = toBareSql(template, context.sourceCode);
      const start = toPlace(template)[0] + 1;
      for (const { pattern, right, message } of WORDS) {
        for (const { 0: word, index } of text.matchAll(pattern)) {
          const written = right?.(word);
          if (written === word) {
            continue;
          }
          const range: AST.Range = [start + index, start + index + word.length];
          context.report({
            loc: {
              start: context.sourceCode.getLocFromIndex(range[0]),
              end: context.sourceCode.getLocFromIndex(range[1]),
            },
            message,
            fix:
              written === undefined
                ? null
                : (fixer: Rule.RuleFixer) =>
                    fixer.replaceTextRange(range, written),
          });
        }
      }
    }
    return {
      'TaggedTemplateExpression[tag.name="sql"] > TemplateLiteral': check,
      'CallExpression[callee.property.name="query"] > TemplateLiteral[quasis.0.value.raw=/^\\s*(--.*\\s+)*(SELECT|INSERT|UPDATE|DELETE|WITH)\\s/i]':
        check,
      'CallExpression[callee.property.name="query"] > Literal[value=/^\\s*(SELECT|INSERT|UPDATE|DELETE|WITH)\\s/i]':
        (node: Node) => {
          context.report({
            node,
            message:
              'SQL is written in backticks, never in quotes (sql.md: layout).',
          });
        },
    };
  },
};

const restrictedSyntax = builtinRules.get('no-restricted-syntax');
/** The core rule under names of its own: a later `no-restricted-syntax` would replace an earlier one. */
export default {
  meta: { name: 'offscreen-server' },
  rules: {
    'file-form': restrictedSyntax,
    'error-place': restrictedSyntax,
    'named-function': restrictedSyntax,
    'hidden-clock': restrictedSyntax,
    'ignored-result': restrictedSyntax,
    mistakes: restrictedSyntax,
    'sql-words': sqlWords,
    'spec-form': restrictedSyntax,
    'spec-chance': restrictedSyntax,
  },
};
