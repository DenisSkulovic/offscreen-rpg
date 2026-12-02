// Test-only `node --import` preload for the entry-point subprocess regression (D6-AC-H01 H05). It replaces ONLY the
// answers of the three read-only git queries the source gate asks, so a developer tree that is dirty or at another
// commit can still drive the real launcher through its real module graph. Everything else (artifact closure, lockfile,
// Node/pg pins, dist hashing, every import) is the real code. Never imported by the launcher or any suite.
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import process from 'node:process';

const real = childProcess.execFileSync;
childProcess.execFileSync = function patched(file, args, options) {
  if (file === 'git' && Array.isArray(args) && args[0] === '-C') {
    const [, dir, ...rest] = args;
    if (rest[0] === 'rev-parse' && rest[1] === '--show-toplevel')
      return `${dir}\n`;
    if (rest[0] === 'rev-parse' && rest[1] === 'HEAD')
      return `${process.env.SE_FAKE_HEAD}\n`;
    if (rest[0] === 'status') return '';
  }
  return real.call(this, file, args, options);
};
syncBuiltinESMExports();
