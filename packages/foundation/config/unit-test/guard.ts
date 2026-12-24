// Loaded before every unit test file (CFG-16): the real network, a child process and a temporary
// folder are refused, so a case that needs one belongs in an integration test.
import childProcess, { ChildProcess } from 'node:child_process';
import dgram from 'node:dgram';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { Server, Socket } from 'node:net';
import process from 'node:process';

/** Replaces functions of a Node module; its types say they are read-only. */
function refuse(target: object, action: string, names: readonly string[]) {
  for (const name of names) {
    Reflect.set(target, name, () => {
      const error = new Error(
        `A unit test must not ${action} (${name}): stub it, or make this an integration test`,
      );
      // The run fails also when the code catches the error: Vitest reports one left unhandled,
      // and node fails a file whose process ends with another status than 0.
      queueMicrotask(() => {
        throw error;
      });
      console.error(error.message);
      process.once('exit', () => (process.exitCode = 1));
      throw error;
    });
  }
}

// `node --test` loads this into the runner too, which starts a process for each file.
if (process.env.NODE_TEST_CONTEXT || process.env.VITEST) {
  refuse(Server.prototype, 'listen on a port', ['listen']);
  refuse(Socket.prototype, 'open a connection', ['connect']);
  refuse(dgram.Socket.prototype, 'open a socket', ['bind', 'connect', 'send']);
  refuse(ChildProcess.prototype, 'start a process', ['spawn']);
  refuse(childProcess, 'start a process', [
    'execFileSync',
    'execSync',
    'spawnSync',
  ]);
  refuse(fs, 'make a temporary folder', ['mkdtemp', 'mkdtempSync']);
  refuse(fs.promises, 'make a temporary folder', ['mkdtemp']);
  syncBuiltinESMExports();
}
if (process.env.NODE_TEST_CONTEXT)
// A handle left open would keep the file, and the run, for ever, also after its command is stopped.
{
  setTimeout(() => {
    console.error(
      'A unit test file left a timer or handle open: ended after 15 s',
    );
    process.kill(process.pid, 'SIGKILL');
  }, 15_000).unref();
}
