// Builds the images of the checked-out revision, pushes them to a registry and prints the digest
// that the registry knows each by (IMG-9). Usage: pnpm images:publish <registry>
import { spawnSync } from 'node:child_process';
import process from 'node:process';

const IMAGES = ['api', 'web', 'worker'];

export type Run = (
  program: string,
  args: readonly string[],
) => { status: number | null; stdout: string };

export type Published = { name: string } & (
  { digest: string } | { failure: 'build failed' | 'push failed' }
);

function readGit(run: Run, ...args: string[]): string {
  const { status, stdout } = run('git', args);
  if (status !== 0) {
    throw new Error(`git ${args.join(' ')} failed`);
  }
  return stdout.trim();
}

function publishImage(
  name: string,
  registry: string,
  revision: string,
  run: Run,
): Published {
  const reference = `${registry}/storyhand-${name}:${revision}`;
  const built = run('docker', [
    'build',
    '-f',
    `infra/images/Dockerfile.${name}`,
    '--build-arg',
    `BUILD_ID=${revision}`,
    '-t',
    reference,
    '.',
  ]);
  if (built.status !== 0) {
    return { name, failure: 'build failed' };
  }
  const pushed = run('docker', ['push', reference]);
  const digest = /digest: (sha256:[0-9a-f]{64})/.exec(pushed.stdout)?.[1];
  return pushed.status === 0 && digest
    ? { name, digest }
    : { name, failure: 'push failed' };
}

export function publishImages(
  registry: string | undefined,
  run: Run,
): Published[] {
  if (!registry) {
    throw new Error('usage: pnpm images:publish <registry>');
  }
  if (readGit(run, 'status', '--porcelain') !== '') {
    throw new Error('the checkout has changes: no revision names them');
  }
  const revision = readGit(run, 'rev-parse', '--short', 'HEAD');
  return IMAGES.map((name) => publishImage(name, registry, revision, run));
}

if (import.meta.main) {
  // Docker tells of its progress and its errors on stderr, which passes through.
  const published = publishImages(process.argv[2], (program, args) =>
    spawnSync(program, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    }),
  );
  for (const image of published) {
    if ('digest' in image) {
      console.log(`${image.name} ${image.digest}`);
    } else {
      console.error(`${image.name}: ${image.failure}`);
      process.exitCode = 1;
    }
  }
}
