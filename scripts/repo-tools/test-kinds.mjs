// The rules of docs/system/engineering-environment.md, "The three kinds of test are never mixed" and
// "Unit tests are instant", as closed lists: what is not permitted there is refused. They read
// manifests, configurations, workflows and file names through `repo`, and run nothing.
import path from 'node:path';
import { jobProblems, sideDoorProblems } from './test-kinds/ci.mjs';
import { checkProblems, fileProblems } from './test-kinds/files.mjs';
import { besideProblems, KINDS } from './test-kinds/runs.mjs';
import {
  formProblems,
  scriptProblems,
  turboProblems,
} from './test-kinds/scripts.mjs';

function manifestsOf({ files: all, read }) {
  return all
    .filter((file) => path.basename(file) === 'package.json')
    .map((file) => {
      const { name, scripts = {} } = JSON.parse(read(file));
      return { unit: path.dirname(file), name, scripts };
    });
}

/** Every departure of `repo` ({ files, read }) from the rules; empty when it has none. */
export function testKindProblems(repo) {
  const manifests = manifestsOf(repo);
  const root = manifests.find(({ unit }) => unit === '.');
  return [
    ...KINDS.filter((kind) => !root.scripts[kind]).map(
      (kind) => `root: no ${kind}`,
    ),
    ...manifests.flatMap(formProblems),
    ...scriptProblems(manifests),
    ...manifests.flatMap(({ unit, scripts }) =>
      Object.entries(scripts).flatMap(([name, script]) =>
        besideProblems(`${unit} ${name}`, script),
      ),
    ),
    ...turboProblems(repo),
    ...fileProblems(repo, manifests),
    ...checkProblems(repo),
    ...sideDoorProblems(repo, manifests),
    ...jobProblems(repo, manifests),
  ];
}
