// Copies the general agent setup into another Git repository:
//   node .agents/tools/copy-core.ts <folder> [--with-stacks]
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { partOf, skillPart } from './parts.ts';

const SOURCE = path.resolve(import.meta.dirname, '../..');
const PROJECT_PAGE = '.agents/project/PROJECT.md';

const git = (cwd: string, ...args: readonly string[]): string =>
  execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });

/** The paths that a Git command prints with `-z`, which leaves every name as it is. */
const paths = (cwd: string, ...args: readonly string[]): string[] =>
  git(cwd, ...args, '-z')
    .split('\0')
    .filter(Boolean);

/** Why nothing may be written to the folder; undefined when it may. */
function refusal(target: string): string | undefined {
  let top: string;
  try {
    top = git(target, 'rev-parse', '--show-toplevel').trim();
  } catch {
    top = '';
  }
  if (top === '' || realpathSync(top) !== realpathSync(target)) {
    return `${target} is not the top folder of a Git repository`;
  }
  if (realpathSync(target) === realpathSync(SOURCE)) {
    return `${target} is the source itself`;
  }
  return git(target, 'status', '--porcelain', '--untracked-files=all') === ''
    ? undefined
    : `${target} has uncommitted changes; commit them first, so that the copy can be undone`;
}

/** The first file that differs from the commit whose name the copy will carry. */
function uncommitted(copied: (file: string) => boolean): string | undefined {
  const changed = [
    ...paths(SOURCE, 'diff', 'HEAD', '--name-only', '--no-renames'),
    ...paths(SOURCE, 'ls-files', '--others', '--exclude-standard'),
  ].find(copied);
  return changed && `${changed} is not committed here`;
}

/** Why a file may not be written to its place: Git could not bring back what is there. */
function obstacle(
  target: string,
  tracked: ReadonlySet<string>,
  file: string,
): string | undefined {
  const steps = file.split('/');
  for (const index of steps.keys()) {
    const place = steps.slice(0, index + 1).join('/');
    const found = lstatSync(path.join(target, place), {
      throwIfNoEntry: false,
    });
    if (found === undefined) {
      return undefined;
    }
    if (found.isSymbolicLink()) {
      return `${place} is a symbolic link there`;
    }
    if (place !== file && !found.isDirectory()) {
      return `${place} is a file there`;
    }
    if (place === file && found.isDirectory()) {
      return `${place} is a folder there`;
    }
  }
  return tracked.has(file) ? undefined : `${file} is not tracked there`;
}

function stop(reason: string): never {
  console.error(`Nothing was copied: ${reason}`);
  process.exit(1);
}

/** The empty project page, with the commit of this copy and a row for each stack that came along. */
function projectPage(commit: string, stackPages: readonly string[]): string {
  const stackOf = (file: string): string => {
    const [, layer, name = ''] = file.split('/');
    return layer === 'skills' ? skillPart(name) : name;
  };
  const rows = [...new Set(stackPages.map(stackOf))].map((stack) => {
    const links = stackPages
      .filter((file) => stackOf(file) === stack)
      .map(
        (file) =>
          `[${file.endsWith('/SKILL.md') ? 'its skill' : path.basename(file, '.md')}](../${path.posix.relative('.agents', file)})`,
      );
    return `| Work with ${stack} | ${links.join(', ')} |`;
  });
  return readFileSync(
    path.join(SOURCE, '.agents/tools/project-page.md'),
    'utf8',
  )
    .replace(/^\| The task .*$/m, (row) => [row, ...rows].join('\n'))
    .replace('the commit of the copy', commit);
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { 'with-stacks': { type: 'boolean', default: false } },
});
const [folder] = positionals;
if (folder === undefined || positionals.length > 1) {
  stop('usage: node .agents/tools/copy-core.ts <folder> [--with-stacks]');
}
const target = path.resolve(folder);
const copied = (file: string): boolean => {
  const part = partOf(file);
  return part === 'core' || (part === 'stack' && values['with-stacks']);
};
const files = paths(SOURCE, 'ls-files').filter(copied);
const problem = refusal(target) ?? uncommitted(copied);
if (problem !== undefined) {
  stop(problem);
}
const newPage = !existsSync(path.join(target, PROJECT_PAGE));
const tracked = new Set(paths(target, 'ls-files'));
for (const file of newPage ? [...files, PROJECT_PAGE] : files) {
  const reason = obstacle(target, tracked, file);
  if (reason !== undefined) {
    stop(reason);
  }
}

for (const file of files) {
  cpSync(path.join(SOURCE, file), path.join(target, file));
}
const commit = git(SOURCE, 'rev-parse', 'HEAD').trim();
console.log(`Copied ${String(files.length)} files from commit ${commit}.`);
if (!newPage) {
  console.log(`Write that commit under "Core version" in ${PROJECT_PAGE}.`);
} else {
  mkdirSync(path.join(target, path.dirname(PROJECT_PAGE)), { recursive: true });
  writeFileSync(
    path.join(target, PROJECT_PAGE),
    projectPage(
      commit,
      files.filter(
        (file) => partOf(file) === 'stack' && /^\.agents\/.*\.md$/.test(file),
      ),
    ),
  );
  console.log(`Now fill in ${PROJECT_PAGE}.`);
}
