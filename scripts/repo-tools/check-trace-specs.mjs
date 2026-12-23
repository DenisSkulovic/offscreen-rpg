// Trace check rule 8: in a package or app that keeps unit specs in its src/, every file with logic
// has its spec beside it and no unit test sits elsewhere. Part of check-trace.mjs.
import { readFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';

const LOGIC = /\.(service|rules|mapper|schema|state|tool)\.tsx?$/;
const SPEC = /\.spec\.[cm]?[jt]sx?$/;
const UNIT_TEST = /\.(spec|test)\.[cm]?[jt]sx?$/;
// Imports a value from the file: a comment or a type import tests nothing.
const imports = (text, name) =>
  new RegExp(
    `^import\\s(?!type\\b)[^;]*?from '\\./${name.replaceAll('.', '\\.')}\\.js'`,
    'm',
  ).test(text);
const stem = (path) => path.replace(/(\.spec)?\.[cm]?[jt]sx?$/, '');

// Every file with logic, outside the fakes, has a spec of its name beside it.
function checkLogic({ unit, inSource, specs }, report) {
  const tested = new Set(specs.map(stem));
  for (const path of inSource.filter((file) => LOGIC.test(file)))
    if (!path.startsWith('src/testing/') && !tested.has(stem(path)))
      report(
        `${unit}/${path} has no ${basename(stem(path))}.spec.ts beside it`,
      );
}

// Every spec tests the file it is named after.
function checkSpecs({ root, unit, inSource, specs }, report) {
  const sources = new Set(
    inSource.filter((path) => !UNIT_TEST.test(path)).map(stem),
  );
  for (const spec of specs) {
    const name = basename(stem(spec));
    const text = readFileSync(join(root, unit, spec), 'utf8');
    if (!sources.has(stem(spec)))
      report(`${unit}/${spec} has no file ${name} beside it`);
    else if (!imports(text, name))
      report(`${unit}/${spec} does not import ./${name}.js`);
  }
}

function checkUnit({ root, unit, paths }, report) {
  const inSource = paths.filter((path) => path.startsWith('src/'));
  const specs = inSource.filter((path) => SPEC.test(path));
  checkLogic({ unit, inSource, specs }, report);
  checkSpecs({ root, unit, inSource, specs }, report);
  const allowed = new Set(specs);
  for (const path of paths.filter((file) => UNIT_TEST.test(file)))
    if (!allowed.has(path) && !/^(test\/public|e2e)\//.test(path))
      report(
        `${unit}/${path} is a unit test outside src/ specs and test/public/`,
      );
}

// `pending`: units with files with logic whose unit tests are not beside them yet.
export function specFindings({ root, files, units }) {
  const findings = [];
  const pending = [];
  const all = files.map((file) => relative(root, file));
  for (const unit of units.filter((dir) => /^(packages|apps)\//.test(dir))) {
    const paths = all
      .filter((path) => path.startsWith(`${unit}/`))
      .map((path) => path.slice(unit.length + 1));
    const has = (pattern) =>
      paths.some((path) => path.startsWith('src/') && pattern.test(path));
    if (has(SPEC))
      checkUnit({ root, unit, paths }, (text) => findings.push({ unit, text }));
    else if (has(LOGIC)) pending.push(unit);
  }
  return { findings, pending: pending.sort() };
}
