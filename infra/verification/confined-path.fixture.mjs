// A folder of stub commands and an environment in which a script finds only them and harmless tools:
// no real kubectl, kind, helm or docker can be reached, whatever the script under test does.
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';

const roots = [];
process.once('exit', () => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const TOOLS = [
  'awk',
  'basename',
  'bash',
  'cat',
  'cmp',
  'comm',
  'dirname',
  'env',
  'flock',
  'grep',
  'head',
  'id',
  'mkdir',
  'mktemp',
  'rm',
  'sed',
  'seq',
  'sleep',
  'sort',
  'stat',
  'tr',
];

/**
 * @param {(root: string) => Record<string, string>} [stubs] the Bash body of each stub command
 * @returns {{ root: string, bin: string, home: string, env: Record<string, string> }}
 */
export function confinedPath(stubs = () => ({})) {
  const root = mkdtempSync(join(tmpdir(), 'confined-path-'));
  roots.push(root);
  const [bin, tools, home] = ['stubs', 'tools', 'home'].map((name) =>
    join(root, name),
  );
  for (const dir of [bin, tools, home]) mkdirSync(dir);
  for (const name of TOOLS) {
    const dir = ['/usr/bin', '/bin'].find((each) =>
      existsSync(join(each, name)),
    );
    if (dir) symlinkSync(join(dir, name), join(tools, name));
  }
  symlinkSync(process.execPath, join(tools, 'node'));
  for (const [name, body] of Object.entries(stubs(root))) {
    writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  }
  return {
    root,
    bin,
    home,
    env: {
      PATH: `${bin}:${tools}`,
      HOME: home,
      TMPDIR: root,
      KUBECONFIG: '/dev/null',
    },
  };
}
