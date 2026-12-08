// Preloaded into the API under `node --watch`, so every restart first checks that the database on the
// configured port is still this checkout's own. It waits rather than exits: a process that dies here has
// loaded no application files, so Node would never restart it on an edit.
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, URL } from 'node:url';

const launcher = fileURLToPath(
  new URL('../../scripts/dev.sh', import.meta.url),
);
const checkDatabase = () =>
  spawnSync('bash', [launcher, 'check-db'], { encoding: 'utf8' });

let check = checkDatabase();
if (check.status !== 0) {
  process.stderr.write(
    `${check.stderr}dev: the API starts once the database passes this check\n`,
  );
  while (check.status !== 0) {
    await sleep(3000);
    check = checkDatabase();
  }
}
