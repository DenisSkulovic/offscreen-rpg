// Trace check rule 8: in a package or app that keeps unit specs in its src/, every file with logic
// has its spec beside it and no unit test sits elsewhere. Part of check-trace.mjs.
import { readFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';

const LOGIC = /\.(service|rules|mapper|schema|state|tool)\.tsx?$/;
const SPEC = /\.spec\.[cm]?[jt]sx?$/;
const UNIT_TEST = /\.(spec|test)\.[cm]?[jt]sx?$/;
const stem = (path) => path.replace(/(\.spec)?\.[cm]?[jt]sx?$/, '');

function checkUnit({ root, unit, paths }, report) {
  const inSource = paths.filter((path) => path.startsWith('src/'));
  const specs = inSource.filter((path) => SPEC.test(path));
  const tested = new Set(specs.map(stem));
  const sources = new Set(
    inSource.filter((path) => !UNIT_TEST.test(path)).map(stem),
  );
  for (const path of inSource)
    if (
      LOGIC.test(path) &&
      !path.startsWith('src/testing/') &&
      !tested.has(stem(path))
    )
      report(
        `${unit}/${path} has no ${basename(stem(path))}.spec.ts beside it`,
      );
  for (const spec of specs) {
    const name = basename(stem(spec));
    if (!sources.has(stem(spec)))
      report(`${unit}/${spec} has no file ${name} beside it`);
    else if (
      !readFileSync(join(root, unit, spec), 'utf8').includes(`'./${name}.js'`)
    )
      report(`${unit}/${spec} does not import ./${name}.js`);
  }
  for (const path of paths)
    if (
      UNIT_TEST.test(path) &&
      !path.startsWith('test/public/') &&
      !(path.startsWith('src/') && SPEC.test(path))
    )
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
