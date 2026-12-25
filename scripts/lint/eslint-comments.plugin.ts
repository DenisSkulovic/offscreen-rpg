// The rules of `@eslint-community/eslint-plugin-eslint-comments` as Oxlint can run them: they report
// at column -1, before the line, and Oxlint stops at a place that does not exist.
import comments from '@eslint-community/eslint-plugin-eslint-comments';
import type { Rule } from 'eslint';

import { overlay } from './overlay.ts';

function onTheLine(problem: Rule.ReportDescriptor): Rule.ReportDescriptor {
  if (!('loc' in problem) || !('start' in problem.loc)) {
    return problem;
  }
  const { start, end } = problem.loc;
  return {
    ...problem,
    loc: {
      start: { line: start.line, column: Math.max(0, start.column) },
      end,
    },
  };
}

function reportingOnTheLine(rule: Rule.RuleModule): Rule.RuleModule {
  return {
    ...rule,
    create: (context) =>
      rule.create(
        overlay(context, {
          report: (problem: Rule.ReportDescriptor): void => {
            context.report(onTheLine(problem));
          },
        }),
      ),
  };
}

export default {
  meta: { name: '@eslint-community/eslint-comments' },
  rules: Object.fromEntries(
    Object.entries(comments.rules).map(([name, rule]) => [
      name,
      reportingOnTheLine(rule),
    ]),
  ),
};
