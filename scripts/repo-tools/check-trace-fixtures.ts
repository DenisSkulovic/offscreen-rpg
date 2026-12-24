// Shared fixtures of the trace check's witnesses: a throwaway repository, its sets and what the
// check says about it.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { onTestFinished } from 'vitest';

const CHECK = join(import.meta.dirname, 'check-trace.ts');
/** File contents by their paths. */
export type Files = Readonly<Record<string, string>>;
type Unit = Readonly<{
  set: string;
  readme?: string;
  /** Files of `src/`. */
  src?: Files;
  /** Files of `test/`. */
  tests?: Files;
}>;
export type Result = Readonly<{ status: number | null; out: string }>;

/** A set that declares these statements, each written from its ID: `DM-1** Works.` */
export const setOf = (...statements: string[]): string =>
  `# Demo requirements\n\nComponent requirements, ID prefix \`DM\`.\n\n## Required behavior\n\n${statements.map((each) => `- **${each}`).join('\n')}\n`;
export const BASE = setOf('DM-1** Works. (inspection)');

type Cells = readonly string[];
const table = (head: string, rows: readonly Cells[]): string =>
  `| ${head} |\n| --- | --- | --- |\n${rows.map((row) => `| ${row.join(' | ')} |`).join('\n')}\n`;
/** The base set with a `## Files` section of these rows. */
export const listing = (
  folders: readonly Cells[],
  files: readonly Cells[],
): string =>
  `${BASE}\n## Files\n\nThe files.\n\n${table('Folder | Holds | May import from', folders)}\n${table('File | Its job | Must not hold', files)}`;
export const folder = (name: string, may = 'none'): Cells => [
  `\`${name}\``,
  'Things',
  may,
];
export const file = (name: string, mark = ''): Cells => [
  `\`${name}\`${mark}`,
  'A job',
  'The rest',
];

/** Builds a repository of workspaces, each with a set, a README and its files. */
export function build(units: Readonly<Record<string, Unit>>) {
  const root = mkdtempSync(join(tmpdir(), 'check-trace-'));
  onTestFinished(() => {
    rmSync(root, { recursive: true, force: true });
  });
  const write = (path: string, body: string): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
  };
  const writeAll = (dir: string, files: Files = {}): void => {
    for (const [name, body] of Object.entries(files)) {
      write(`${dir}/${name}`, body);
    }
  };
  write(
    'pnpm-workspace.yaml',
    'packages:\n  - packages/*\n  - apps/*\n  - tools/*\ncatalog:\n  a: 1\n',
  );
  for (const [unit, { set, readme, src, tests }] of Object.entries(units)) {
    writeAll(unit, {
      'package.json': '{}',
      'README.md':
        readme ??
        '# Demo\n\nRequirements: [REQUIREMENTS.md](REQUIREMENTS.md).\n',
      'REQUIREMENTS.md': set,
    });
    writeAll(`${unit}/src`, src);
    writeAll(`${unit}/test`, tests);
  }
  const check = (
    args: readonly string[] = [],
    env: NodeJS.ProcessEnv = {},
  ): Result => {
    const { status, stdout } = spawnSync(
      process.execPath,
      [CHECK, ...args, root],
      { encoding: 'utf8', env: { ...process.env, ...env } },
    );
    return { status, out: stdout };
  };
  const git = (...args: string[]): void => {
    const identity = [
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@example.invalid',
    ];
    execFileSync('git', ['-C', root, ...identity, ...args], { stdio: 'pipe' });
  };
  /** Commits the repository as it is; answers how the check compares later edits with it. */
  const asTarget = (): (() => Result) => {
    git('init', '-q');
    git('add', '-A');
    git('commit', '-qm', 'target');
    return () => check(['--target', 'HEAD']);
  };
  return { write, check, asTarget };
}
export const run = (units: Readonly<Record<string, Unit>>): Result =>
  build(units).check();
/** One package whose set lists these folders and files. */
export const demo = (
  folders: readonly Cells[],
  files: readonly Cells[],
  src: Files = {},
): Result => run({ 'packages/demo': { set: listing(folders, files), src } });

/** The check passes and says that it applied the rule and found nothing. */
export function passes({ status, out }: Result, rule: number): void {
  assert.equal(status, 0, out);
  assert.match(out, new RegExp(`^rule ${String(rule)} FAIL: .*: 0$`, 'm'));
}
export function refuses(
  { status, out }: Result,
  ...findings: readonly RegExp[]
): void {
  assert.equal(status, 1, out);
  for (const finding of findings) {
    assert.match(out, finding);
  }
}
