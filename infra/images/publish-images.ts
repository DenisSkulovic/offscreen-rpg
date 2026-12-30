// Builds the images of the checked-out revision, pushes them to a registry and prints the digest
// that the registry knows each by (IMG-9). Usage: pnpm images:publish <registry>
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';

const IMAGES = ['api', 'web', 'worker'];

export type Run = (
  program: string,
  args: readonly string[],
  folder?: string,
) => { status: number | null; stdout: string };

export type Published = { name: string } & (
  { digest: string } | { failure: 'build failed' | 'push failed' }
);

function succeed(run: Run, program: string, ...args: string[]): string {
  const { status, stdout } = run(program, args);
  if (status !== 0) {
    throw new Error(`${program} failed: ${args.join(' ')}`);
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
  const dockerfile = `infra/images/Dockerfile.${name}`;
  const buildId = `BUILD_ID=${revision}`;
  const built = run('docker', [
    'build',
    '-f',
    dockerfile,
    '--build-arg',
    buildId,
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

/** Builds from a copy of the revision in the folder `source`, so nothing else gets into an image. */
export function publishImages(
  registry: string | undefined,
  source: string,
  run: Run,
): Published[] {
  if (!registry) {
    throw new Error('usage: pnpm images:publish <registry>');
  }
  const revision = succeed(run, 'git', 'rev-parse', '--short', 'HEAD');
  const archive = join(source, 'source.tar');
  succeed(run, 'git', 'archive', '--output', archive, revision);
  succeed(run, 'tar', '-xf', archive, '-C', source);
  const runInSource: Run = (program, args) => run(program, args, source);
  return IMAGES.map((name) =>
    publishImage(name, registry, revision, runInSource),
  );
}

function runHere(
  program: string,
  args: readonly string[],
  folder?: string,
): ReturnType<Run> {
  // Docker tells of its progress and its errors on stderr, which passes through.
  const ended = spawnSync(program, args, {
    cwd: folder,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  if (ended.error) {
    console.error(ended.error.message);
  }
  return ended;
}

function report(image: Published): void {
  if ('digest' in image) {
    console.log(`${image.name} ${image.digest}`);
  } else {
    console.error(`${image.name}: ${image.failure}`);
    process.exitCode = 1;
  }
}

if (import.meta.main) {
  const source = mkdtempSync(join(tmpdir(), 'storyhand-images-'));
  try {
    publishImages(process.argv[2], source, runHere).forEach(report);
  } finally {
    rmSync(source, { recursive: true });
  }
}
