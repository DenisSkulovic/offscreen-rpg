import { expect, test } from 'vitest';

import { publishImages } from '../publish-images.ts';

const DIGEST = `sha256:${'a'.repeat(64)}`;
const PUSHED = `abc1234: digest: ${DIGEST} size: 856\n`;

/** Git and Docker of a clean checkout, unless a command is given another answer. */
function setup(given: Record<string, { status: number; stdout: string }> = {}) {
  const commands: string[] = [];
  const run = (program: string, args: readonly string[]) => {
    const command = [program, ...args].join(' ');
    commands.push(command);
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
  `docker build -f infra/images/Dockerfile.${name} --build-arg BUILD_ID=abc1234 -t registry:5000/storyhand-${name}:abc1234 .`;
const push = (name: string) =>
  `docker push registry:5000/storyhand-${name}:abc1234`;

test('IMG-9 builds and pushes each image of the revision and reports its digest', () => {
  const { commands, run } = setup();

  const published = publishImages('registry:5000', run);

  expect(published).toStrictEqual([
    { name: 'api', digest: DIGEST },
    { name: 'web', digest: DIGEST },
    { name: 'worker', digest: DIGEST },
  ]);
  expect(commands.slice(2)).toStrictEqual([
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

    const published = publishImages('registry:5000', run);

    expect(published).toStrictEqual([
      { name: 'api', digest: DIGEST },
      { name: 'web', failure },
      { name: 'worker', digest: DIGEST },
    ]);
  },
);

test('IMG-9 builds nothing from a checkout with changes', () => {
  const { commands, run } = setup({
    'git status': { status: 0, stdout: '?? apps/web/notes.md\n' },
  });

  expect(() => publishImages('registry:5000', run)).toThrow(
    'the checkout has changes',
  );
  expect(commands).toStrictEqual(['git status --porcelain']);
});

test('IMG-9 builds nothing without a registry', () => {
  const { commands, run } = setup();

  expect(() => publishImages(undefined, run)).toThrow(
    'usage: pnpm images:publish <registry>',
  );
  expect(commands).toStrictEqual([]);
});
