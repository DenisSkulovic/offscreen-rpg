// Loaded before every unit test file (CFG-16): a real network, name lookup, child process or file
// system write is refused, so a case that needs one belongs in an integration test. A refusal is
// also recorded for the command that started the run, which fails it even when the code catches the
// error.
import childProcess, { ChildProcess } from 'node:child_process';
import dgram from 'node:dgram';
import dns from 'node:dns';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { Server, Socket } from 'node:net';
import { relative } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import workerThreads from 'node:worker_threads';

const {
  NODE_OPTIONS,
  UNIT_TEST_COMMAND: command,
  UNIT_TEST_FILE: starter,
  UNIT_TEST_REFUSALS: record,
} = process.env;
const GUARD_ENV = {
  NODE_OPTIONS,
  UNIT_TEST_COMMAND: command,
  UNIT_TEST_REFUSALS: record,
};

/** The test file on the stack, or the one being run when the effect started without it (a fetch). */
function culprit(stack) {
  if (starter) return starter;
  const own = stack
    .split('\n')
    .filter((line) => !/node:|node_modules|unit-test\/guard/u.test(line))
    .map((line) => /(?:file:\/\/)?(\/.*?):\d+:\d+\)?$/u.exec(line)?.[1])
    .filter(Boolean);
  const running = globalThis.__vitest_worker__?.filepath ?? process.argv[1];
  return relative(process.cwd(), own.at(-1) ?? running ?? '');
}

function refusal(action, name) {
  const error = new Error(
    `A unit test must not ${action} (${name}): stub it, or make this an integration test`,
  );
  writeSync(
    refusals,
    `${culprit(error.stack)}: must not ${action} (${name})\n`,
  );
  return error;
}

const COVERAGE = /node_modules\/@vitest\/coverage-v8\//u;
/** Vitest's coverage writes its own report from inside the process that runs the tests. */
const forCoverage = () =>
  COVERAGE.test(
    new Error('caller').stack
      .split('\n')
      .slice(1)
      .find((line) => !/unit-test\/guard/u.test(line)) ?? '',
  );

const refuse = (target, action, names) => {
  for (const name of names) {
    const original = target[name];
    target[name] = (...args) => {
      if (forCoverage()) return original.apply(target, args);
      throw refusal(action, name);
    };
  }
};

const WRITES = [
  ...['appendFile', 'chmod', 'chown', 'copyFile', 'cp', 'lchown', 'link'],
  ...['lutimes', 'mkdir', 'mkdtemp', 'rename', 'rm', 'rmdir', 'symlink'],
  ...['truncate', 'unlink', 'utimes', 'writeFile'],
];
const { O_APPEND, O_CREAT, O_RDWR, O_TRUNC, O_WRONLY } = fs.constants;
const WRITING = O_APPEND | O_CREAT | O_RDWR | O_TRUNC | O_WRONLY;
const writes = (flags) =>
  typeof flags === 'number'
    ? (flags & WRITING) !== 0
    : /[wa+]/u.test(typeof flags === 'string' ? flags : 'r');

/** Opening to read passes; opening to write is refused. */
function refuseOpenToWrite(target, name) {
  const original = target[name];
  target[name] = (path, flags, ...rest) => {
    if (writes(flags)) throw refusal('write a file', name);
    return original.call(target, path, flags, ...rest);
  };
}

const LOOKUPS = Object.keys(dns).filter((name) =>
  /^(?:lookup|resolve|reverse)/u.test(name),
);

/** A worker thread runs under the guard too, whatever environment or options it is given. */
class GuardedWorker extends workerThreads.Worker {
  constructor(file, options = {}) {
    // node does not load the guard into a thread that runs text.
    if (options.eval) throw refusal('start a thread from text', 'Worker');
    const starter = culprit(new Error('here').stack);
    const { env = process.env } = options;
    super(file, {
      ...options,
      env: { ...env, ...GUARD_ENV, UNIT_TEST_FILE: starter },
    });
  }
}

function guard() {
  refuse(Server.prototype, 'listen on a port', ['listen']);
  refuse(Socket.prototype, 'open a connection', ['connect']);
  refuse(dgram.Socket.prototype, 'open a socket', ['bind', 'connect', 'send']);
  for (const target of [
    dns,
    dns.promises,
    dns.Resolver.prototype,
    dns.promises.Resolver.prototype,
  ])
    refuse(target, 'look up a name', LOOKUPS);
  refuse(ChildProcess.prototype, 'start a process', ['spawn']);
  refuse(childProcess, 'start a process', [
    'execFileSync',
    'execSync',
    'spawnSync',
  ]);
  workerThreads.Worker = GuardedWorker;
  const sync = WRITES.map((name) => `${name}Sync`);
  refuse(fs, 'write a file', [...WRITES, ...sync, 'createWriteStream']);
  refuse(fs.promises, 'write a file', WRITES);
  refuseOpenToWrite(fs, 'open');
  refuseOpenToWrite(fs, 'openSync');
  refuseOpenToWrite(fs.promises, 'open');
  syncBuiltinESMExports();
}

if (!command || !record)
  throw new Error(
    `${fileURLToPath(import.meta.url)} is loaded by the unit test commands only`,
  );
// Opened before the guard: node's own append would run into it.
const { writeSync } = fs;
const refusals = fs.openSync(record, 'a');
// The runner itself, the command's own child, loads this too; every process it starts runs tests.
if (process.ppid !== Number(command)) guard();
