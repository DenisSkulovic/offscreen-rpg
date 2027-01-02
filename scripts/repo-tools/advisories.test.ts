// Specification test of docs/system/engineering-environment.md, "What CI runs": a new advisory is
// told. advisories.fixture.json holds what `pnpm audit --prod --json` of pnpm 11.19.0 printed: on
// this workspace (clean), against a local registry that answered with invented advisories
// (several) or with an error (refused), and with none to reach (unreachable).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import recorded from './advisories.fixture.json' with { type: 'json' };
import { describeNew, readAdvisories } from './advisories.ts';

const several = readAdvisories(JSON.stringify(recorded.several));

const NEXT =
  '- https://github.com/advisories/GHSA-aaaa-bbbb-cccc in `next`: critical, fixed in `>=16.99.0`';
const NEST =
  '- https://github.com/advisories/GHSA-dddd-eeee-ffff in `@nestjs/core`: moderate, fixed in `>=99.0.1`';
const ZOD =
  '- https://github.com/advisories/GHSA-gggg-hhhh-iiii in `zod`: low, no fixed version named';

const textOf = (...lines: string[]) =>
  [
    '`pnpm audit --prod` lists these without a recorded reason:',
    '',
    ...lines,
    '',
    'Raise the dependency, or record under `auditConfig` in `pnpm-workspace.yaml` why it does not reach the product.',
  ].join('\n');

test('a clean audit has nothing to write, with or without an open issue', () => {
  const advisories = readAdvisories(JSON.stringify(recorded.clean));
  assert.equal(describeNew(advisories), undefined);
  assert.equal(describeNew(advisories, textOf(NEXT)), undefined);
});

test('several advisories are named with package, severity, link and fixed version', () => {
  assert.equal(describeNew(several), textOf(NEXT, NEST, ZOD));
});

test('beside what the open issue names, only what is new is written', () => {
  assert.equal(describeNew(several, textOf(NEXT, ZOD)), textOf(NEST));
});

test('what the open issue and its comments name, whatever their line ends, is not written again', () => {
  const told = `${textOf(NEXT)}\r\n${textOf(NEST, ZOD).replaceAll('\n', '\r\n')}`;
  assert.equal(describeNew(several, told), undefined);
});

test('the same advisory against another package is new', () => {
  const told = textOf(NEXT.replace('`next`', '`other`'), NEST, ZOD);
  assert.equal(describeNew(several, told), textOf(NEXT));
});

/** The recorded report with one value of its first advisory replaced. */
const withValue = (key: string, value: string) =>
  JSON.stringify({
    advisories: {
      1: { ...recorded.several.advisories['1'], [key]: value },
    },
  });

// pnpm passes the registry's link and name on as they are.
test.each([
  [
    'a link with a query and a fragment',
    'url',
    'https://x.test/a?id=1&b=%20#c',
    NEXT.replace(/https:\S+/u, 'https://x.test/a?id=1&b=%20#c'),
  ],
  [
    'no link',
    'url',
    '',
    NEXT.replace(/https:\S+/u, 'an advisory without a link'),
  ],
  [
    'an old package name',
    'module_name',
    "Old(name)!*'",
    NEXT.replace('`next`', "`Old(name)!*'`"),
  ],
])('%s is reported', (_, key, value, line) => {
  assert.equal(
    describeNew(readAdvisories(withValue(key, value))),
    textOf(line),
  );
});

test.each([
  ['nothing', ''],
  ['text that is not JSON', 'No known vulnerabilities found'],
  ['a registry that refused', JSON.stringify(recorded.refused)],
  ['a registry that was not reached', JSON.stringify(recorded.unreachable)],
  ['a report without advisories', '{}'],
  ['a severity nobody knows', withValue('severity', 'urgent')],
  ['a package name with markdown', withValue('module_name', 'a` @someone')],
  ['a link with markdown', withValue('url', 'https://x.test/) @someone')],
  ['a version with markdown', withValue('patched_versions', '>=1\n@someone')],
])('%s is no report, and never a clean one', (_, output) => {
  assert.throws(() => readAdvisories(output), /no report that can be read/u);
});
