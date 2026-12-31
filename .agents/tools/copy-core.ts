// Copies the general agent setup into another Git repository:
//   node .agents/tools/copy-core.ts <folder> [--with-stacks]
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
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
  }).trim();

/** Why nothing may be written to the folder; undefined when it may. */
function refusal(target: string): string | undefined {
  let top: string;
  try {
    top = git(target, 'rev-parse', '--show-toplevel');
  } catch {
    top = '';
  }
  if (top === '' || realpathSync(top) !== realpathSync(target)) {
    return `${target} is not the top folder of a Git repository`;
  }
  if (realpathSync(target) === realpathSync(SOURCE)) {
    return `${target} is the source itself`;
  }
  return git(target, 'status', '--porcelain') === ''
    ? undefined
    : `${target} has uncommitted changes; commit them first, so that the copy can be undone`;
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
const problem =
  folder === undefined || positionals.length > 1
    ? 'usage: node .agents/tools/copy-core.ts <folder> [--with-stacks]'
    : refusal(path.resolve(folder));
if (folder === undefined || problem !== undefined) {
  console.error(`Nothing was copied: ${problem ?? ''}`);
  process.exit(1);
}

const target = path.resolve(folder);
const files = git(
  SOURCE,
  'ls-files',
  '--cached',
  '--others',
  '--exclude-standard',
)
  .split('\n')
  .filter((file) => existsSync(path.join(SOURCE, file)))
  .filter((file) => {
    const part = partOf(file);
    return part === 'core' || (part === 'stack' && values['with-stacks']);
  });
for (const file of files) {
  cpSync(path.join(SOURCE, file), path.join(target, file));
}
const commit = git(SOURCE, 'rev-parse', 'HEAD');
console.log(`Copied ${String(files.length)} files from commit ${commit}.`);
if (existsSync(path.join(target, PROJECT_PAGE))) {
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
