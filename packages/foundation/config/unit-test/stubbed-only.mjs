// Loaded before every unit test file (CFG-16): a real network, child process or file system write is
// refused, so a case that needs one fails at once and belongs in an integration test.
import childProcess, { ChildProcess } from 'node:child_process';
import dgram from 'node:dgram';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { Server, Socket } from 'node:net';
import process from 'node:process';

const refuse = (target, action, names) => {
  for (const name of names)
    target[name] = () => {
      throw new Error(
        `A unit test must not ${action} (${name}): stub it, or make this an integration test`,
      );
    };
};

const WRITES = [
  ...['appendFile', 'chmod', 'copyFile', 'cp', 'link', 'mkdir', 'mkdtemp'],
  ...['rename', 'rm', 'rmdir', 'symlink', 'truncate', 'unlink', 'writeFile'],
];

// The runner loads this too, and starts one process per file; only those run tests.
if (process.env.NODE_TEST_CONTEXT) {
  refuse(Server.prototype, 'listen on a port', ['listen']);
  refuse(Socket.prototype, 'open a connection', ['connect']);
  refuse(dgram.Socket.prototype, 'open a socket', ['bind', 'send']);
  refuse(ChildProcess.prototype, 'start a process', ['spawn']);
  refuse(childProcess, 'start a process', [
    'execFileSync',
    'execSync',
    'spawnSync',
  ]);
  const sync = WRITES.map((name) => `${name}Sync`);
  refuse(fs, 'write a file', [...WRITES, ...sync, 'createWriteStream']);
  refuse(fs.promises, 'write a file', WRITES);
  syncBuiltinESMExports();
}
