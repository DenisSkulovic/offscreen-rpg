// Rules for every file, as an Oxlint plugin: rules of ESLint plugins that Oxlint cannot start as they
// are; oxlint.config.ts sets them.
import type { Rule } from 'eslint';
import { builtinRules } from 'eslint/use-at-your-own-risk';
import sonarjs from 'eslint-plugin-sonarjs';
import ts from 'typescript-eslint';

import { overlay } from './overlay.ts';

/** What typescript-eslint's rules ask of a parser when they do not ask for a type. */
const COMPILER = {
  emitDecoratorMetadata: true,
  experimentalDecorators: true,
};
const SERVICES = {
  ...COMPILER,
  isolatedDeclarations: false,
  esTreeNodeToTSNodeMap: new Map(),
  tsNodeToESTreeNodeMap: new Map(),
  program: { getCompilerOptions: () => COMPILER },
};

/** The rule in a context where these members of it and of its source are replaced. */
function inContext(
  rule: Rule.RuleModule,
  context: Readonly<Record<string, unknown>>,
  source: Readonly<Record<string, unknown>>,
): Rule.RuleModule {
  return {
    ...rule,
    create: (given) =>
      rule.create(
        overlay(given, {
          ...context,
          sourceCode: overlay(given.sourceCode, source),
        }),
      ),
  };
}

const isRule = (value: unknown): value is Rule.RuleModule =>
  typeof value === 'object' && value !== null && 'create' in value;

function ruleOf(plugin: object, name: string): Rule.RuleModule {
  const rules: unknown = Reflect.get(plugin, 'rules');
  const rule: unknown =
    typeof rules === 'object' && rules !== null
      ? Reflect.get(rules, name)
      : undefined;
  if (!isRule(rule)) {
    throw new Error(`The plugin has no rule ${name}`);
  }
  return rule;
}

function typescriptRule(name: string): Rule.RuleModule {
  return inContext(ruleOf(ts.plugin, name), {}, { parserServices: SERVICES });
}

export default {
  meta: { name: 'offscreen' },
  rules: {
    'no-restricted-syntax': builtinRules.get('no-restricted-syntax'),
    'naming-convention': typescriptRule('naming-convention'),
    'consistent-type-imports': typescriptRule('consistent-type-imports'),
    'member-ordering': typescriptRule('member-ordering'),
    // It parses each comment to see whether it is code.
    'no-commented-code': inContext(
      ruleOf(sonarjs, 'no-commented-code'),
      { languageOptions: { parser: ts.parser, parserOptions: {} } },
      { parserServices: {} },
    ),
  },
};
