import { relative } from 'node:path';
import process from 'node:process';

import { overLimit } from './limit.mjs';

const fileOf = (module) => relative(process.cwd(), module.moduleId);
const casesOf = (module) => [...module.children.allTests()];

const measuredIn = (module) => {
  const file = fileOf(module);
  const cases = casesOf(module).map((test) => ({
    file,
    name: test.fullName,
    ms: test.diagnostic()?.duration ?? 0,
  }));
  // What is left of a file's run is its once-only hooks.
  const inCases = cases.reduce((sum, { ms }) => sum + ms, 0);
  const outside = module.diagnostic().duration - inCases;
  return [...cases, { file, name: 'outside its cases', ms: outside }];
};

const triedAgain = (module) =>
  casesOf(module)
    .filter((test) => (test.diagnostic()?.retryCount ?? 0) > 0)
    .map(
      (test) =>
        `${fileOf(module)} > ${test.fullName}: passed only on another try`,
    );

/** What a project's own configuration can still change about how its tests run. */
const projectProblems = ({ name, config }) => [
  ...(config.browser?.enabled
    ? [`${name}: runs in a browser, so it is not a unit test`]
    : []),
  ...(config.env?.NODE_OPTIONS === undefined
    ? []
    : [`${name}: replaces NODE_OPTIONS, which loads the guard`]),
];

/**
 * A Vitest reporter that names what broke the rules of a unit test run and fails it.
 * @public Vitest loads it by address.
 */
// eslint-disable-next-line import-x/no-default-export -- Vitest loads a reporter from its default export
export default class UnitTestJudge {
  onTestRunEnd(modules) {
    const projects = new Set(modules.map((module) => module.project));
    const problems = [
      ...[...projects].flatMap(projectProblems),
      ...modules.flatMap(triedAgain),
    ];
    const report =
      overLimit(modules.flatMap(measuredIn)) +
      problems.map((problem) => `\nunit-test-vitest: ${problem}\n`).join('');
    if (!report) return;
    process.stderr.write(report);
    process.exitCode = 1;
  }
}
