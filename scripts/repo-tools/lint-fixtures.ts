// Runs the repository's own Oxlint configuration on the code of the lint cases. Cases that wait at
// the same time share a run: a start of Oxlint costs more than any case.
import { execFile } from 'node:child_process';
import { cpSync, globSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '../..');
const WORK = path.join(ROOT, 'build/lint-cases');
/** What Oxlint calls a rule it has built in, and what this repository calls it. */
const BUILT_IN: Readonly<Record<string, string>> = {
  eslint: '',
  typescript: '@typescript-eslint/',
  import: 'import-x/',
  next: '@next/next/',
};

export interface Finding {
  readonly rule: string;
  readonly message: string;
}
interface Case {
  readonly file: string;
  readonly code: string;
  readonly settle: (findings: readonly Finding[]) => void;
  readonly fail: (error: unknown) => void;
}
interface Report {
  readonly diagnostics: readonly {
    readonly filename: string;
    readonly code?: string;
    readonly message: string;
  }[];
}

const isReport = (value: unknown): value is Report =>
  typeof value === 'object' && value !== null && 'diagnostics' in value;

let waiting: Case[] = [];

/** What lint says about `code` as the content of `file`, a path in the repository. No file of the repository changes. */
export async function lint(
  file: string,
  code: string,
): Promise<readonly Finding[]> {
  return await new Promise((settle, fail) => {
    waiting.push({ file, code, settle, fail });
    if (waiting.length === 1) {
      setImmediate(() => {
        lintWaiting().catch(fail);
      });
    }
  });
}

/** Lints the waiting cases in one run: a tree with its own configuration for each round of paths. */
async function lintWaiting(): Promise<void> {
  const cases = waiting;
  waiting = [];
  const trees = path.join(WORK, String(process.pid));
  try {
    writeConfig(trees, '{ options: config.options }');
    const placed = toRounds(cases).flatMap((round, index) => {
      plant(path.join(trees, String(index)), round);
      return round.map((one) => ({
        one,
        place: `${String(index)}/${one.file}`,
      }));
    });
    const { diagnostics } = await run(trees);
    const crash = diagnostics.find(({ message }) =>
      message.startsWith('Error running JS plugin'),
    );
    if (crash) {
      throw new Error(`${crash.filename}: ${crash.message}`);
    }
    const places = new Set(placed.map(({ place }) => place));
    const other = diagnostics.find(({ filename }) => !places.has(filename));
    if (other) {
      throw new Error(`${other.filename}: ${other.message}`);
    }
    for (const { one, place } of placed) {
      one.settle(
        diagnostics
          .filter(({ filename }) => filename === place)
          .map(({ code, message }) => ({ rule: toRule(code), message })),
      );
    }
  } catch (error) {
    for (const { fail } of cases) {
      fail(error);
    }
  } finally {
    rmSync(trees, { recursive: true, force: true });
  }
}

/** The repository's configuration for one folder. Oxlint takes `options` from the outermost only. */
function writeConfig(folder: string, content: string): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    path.join(folder, 'oxlint.config.ts'),
    `import config from '${path.join(ROOT, 'oxlint.config.ts')}';\nexport default ${content};\n`,
  );
}

/** Rounds in which no file stands twice. */
function toRounds(cases: readonly Case[]): Case[][] {
  const rounds: Case[][] = [];
  const seen = new Map<string, number>();
  for (const one of cases) {
    const round = seen.get(one.file) ?? 0;
    seen.set(one.file, round + 1);
    (rounds[round] ??= []).push(one);
  }
  return rounds;
}

/** The cases at their paths, beside the manifests that rules read. */
function plant(tree: string, cases: readonly Case[]): void {
  const write = (file: string, text: string): void => {
    const target = path.join(tree, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
  };
  for (const manifest of globSync(
    [
      'package.json',
      '{apps,tools}/*/package.json',
      'packages/*/*/package.json',
    ],
    { cwd: ROOT },
  )) {
    cpSync(path.join(ROOT, manifest), path.join(tree, manifest));
  }
  writeConfig(tree, 'Object.assign({}, config, { options: undefined })');
  write(
    'tsconfig.json',
    JSON.stringify({
      extends: path.join(
        ROOT,
        'packages/foundation/config/typescript/web.json',
      ),
      compilerOptions: {
        types: ['node'],
        typeRoots: [path.join(ROOT, 'apps/api/node_modules/@types')],
        allowJs: true,
        noEmit: true,
      },
      include: ['**/*'],
    }),
  );
  for (const { file, code } of cases) {
    write(file, code);
  }
}

async function run(trees: string): Promise<Report> {
  const command = path.join(ROOT, 'node_modules/.bin/oxlint');
  const answer = await new Promise<string>((resolve) => {
    execFile(
      command,
      [
        '--threads=2',
        '--no-ignore',
        '--ignore-pattern',
        '**/oxlint.config.ts',
        '--format',
        'json',
        '.',
      ],
      { cwd: trees, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
      // Findings end the command with a failure too, so its answer decides.
      (_error, stdout, stderr) => {
        resolve(stdout === '' ? stderr : stdout);
      },
    );
  });
  if (!answer.trimStart().startsWith('{')) {
    throw new Error(`Oxlint did not run: ${answer}`);
  }
  const report: unknown = JSON.parse(answer);
  if (!isReport(report)) {
    throw new Error(`Oxlint gave no report: ${answer.slice(0, 200)}`);
  }
  return report;
}

/** `typescript(no-explicit-any)` as `@typescript-eslint/no-explicit-any`. */
function toRule(code: string | undefined): string {
  const [, plugin = 'oxlint', rule = 'failed'] =
    /^(.+?)\((.+)\)$/u.exec(code ?? '') ?? [];
  return `${BUILT_IN[plugin] ?? `${plugin}/`}${rule}`;
}
