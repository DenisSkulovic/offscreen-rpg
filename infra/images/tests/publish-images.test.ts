import { expect, test } from 'vitest';

import { publishImages } from '../publish-images.ts';

const DIGEST = `sha256:${'a'.repeat(64)}`;
const PUSHED = `abc1234: digest: ${DIGEST} size: 856\n`;

const SOURCE = '/tmp/source';

/** Git, tar and Docker that succeed, unless a command is given another answer. */
function setup(given: Record<string, { status: number; stdout: string }> = {}) {
  const commands: string[] = [];
  const run = (program: string, args: readonly string[], folder?: string) => {
    const command = [program, ...args].join(' ');
    commands.push(folder ? `in ${folder}: ${command}` : command);
    const answer = Object.entries(given).find(([part]) =>
      command.includes(part),
    )?.[1];
    if (answer) {
      return answer;
    }
    const printed = Object.entries({
      'git rev-parse': 'abc1234\n',
      'docker push': PUSHED,
    }).find(([start]) => command.startsWith(start))?.[1];
    return { status: 0, stdout: printed ?? '' };
  };
  return { commands, run };
}

const build = (name: string) =>
  `in ${SOURCE}: docker build -f infra/images/Dockerfile.${name} --build-arg BUILD_ID=abc1234 -t registry:5000/storyhand-${name}:abc1234 .`;
const push = (name: string) =>
  `in ${SOURCE}: docker push registry:5000/storyhand-${name}:abc1234`;

test('IMG-9 builds and pushes each image of the revision and reports its digest', () => {
  const { commands, run } = setup();

  const published = publishImages('registry:5000', SOURCE, run);

  expect(published).toStrictEqual([
    { name: 'api', digest: DIGEST },
    { name: 'web', digest: DIGEST },
    { name: 'worker', digest: DIGEST },
  ]);
  expect(commands).toStrictEqual([
    'git rev-parse --short HEAD',
    `git archive --output ${SOURCE}/source.tar abc1234`,
    `tar -xf ${SOURCE}/source.tar -C ${SOURCE}`,
    build('api'),
    push('api'),
    build('web'),
    push('web'),
    build('worker'),
    push('worker'),
  ]);
});

test.each([
  {
    fails: 'a build',
    command: 'Dockerfile.web',
    answer: { status: 1, stdout: '' },
    failure: 'build failed',
  },
  {
    fails: 'a push',
    command: 'push registry:5000/storyhand-web',
    answer: { status: 1, stdout: PUSHED },
    failure: 'push failed',
  },
  {
    fails: 'a push that names no digest',
    command: 'push registry:5000/storyhand-web',
    answer: { status: 0, stdout: 'done\n' },
    failure: 'push failed',
  },
])(
  'IMG-9 $fails names the image, gives it no digest and leaves the others',
  ({ command, answer, failure }) => {
    const { run } = setup({ [command]: answer });

    const published = publishImages('registry:5000', SOURCE, run);

    expect(published).toStrictEqual([
      { name: 'api', digest: DIGEST },
      { name: 'web', failure },
      { name: 'worker', digest: DIGEST },
    ]);
  },
);

test.each([
  { command: 'git archive', error: 'git failed' },
  { command: 'tar -xf', error: 'tar failed' },
])(
  'IMG-9 builds nothing when the source of the revision cannot be read: $command',
  ({ command, error }) => {
    const { commands, run } = setup({ [command]: { status: 1, stdout: '' } });

    expect(() => publishImages('registry:5000', SOURCE, run)).toThrow(error);
    expect(commands.some((ran) => ran.includes('docker'))).toBe(false);
  },
);

test('IMG-9 builds nothing without a registry', () => {
  const { commands, run } = setup();

  expect(() => publishImages(undefined, SOURCE, run)).toThrow(
    'usage: pnpm images:publish <registry>',
  );
  expect(commands).toStrictEqual([]);
});
