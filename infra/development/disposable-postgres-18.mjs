// Own disposable PostgreSQL 18 primary for provider-free qualification (loopback only).
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const IMAGE = 'postgres:18.7-trixie';

function docker(args) {
  const run = spawnSync('docker', args, { encoding: 'utf8' });
  if (run.status !== 0) {
    throw new Error(
      run.stderr || run.stdout || `docker ${args.join(' ')} failed`,
    );
  }
  return (run.stdout || '').trim();
}

function waitReady(name, password) {
  for (let i = 0; i < 60; i += 1) {
    const probe = spawnSync(
      'docker',
      [
        'exec',
        name,
        'env',
        `PGPASSWORD=${password}`,
        'pg_isready',
        '-h',
        '127.0.0.1',
        '-U',
        'postgres',
      ],
      { encoding: 'utf8' },
    );
    if (probe.status === 0) return;
    spawnSync('sleep', ['0.5']);
  }
  throw new Error('postgres did not become ready in time');
}

export function startDisposablePostgres18() {
  const name = `offscreen-live-act-${randomBytes(4).toString('hex')}`;
  const password = randomBytes(12).toString('hex');
  const port = 20_000 + (randomBytes(2).readUInt16BE(0) % 15_000);
  docker([
    'run',
    '-d',
    '--name',
    name,
    '-e',
    `POSTGRES_PASSWORD=${password}`,
    '-p',
    `127.0.0.1:${port}:5432`,
    IMAGE,
  ]);
  waitReady(name, password);
  const adminUrl = `postgres://postgres:${encodeURIComponent(password)}@127.0.0.1:${port}/postgres`;
  return {
    name,
    port,
    adminUrl,
    stop() {
      spawnSync('docker', ['rm', '-f', name], { stdio: 'ignore' });
    },
  };
}

if (process.argv[2] === 'print-start') {
  const inst = startDisposablePostgres18();
  console.log(JSON.stringify({ name: inst.name, adminUrl: inst.adminUrl }));
} else if (process.argv[2] === 'stop' && process.argv[3]) {
  spawnSync('docker', ['rm', '-f', process.argv[3]], { stdio: 'inherit' });
}
