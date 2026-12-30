import assert from 'node:assert/strict';
import { test } from 'vitest';

import { assertHelmAvailable as ofRelease } from '../helm-version.mjs';
import { assertHelmAvailable as ofRender } from '../render.mjs';

const answers = (version) => () => ({
  ok: true,
  status: 0,
  stdout: `${version}\n`,
});

for (const [name, assertHelm] of [
  ['helm-version.mjs', ofRelease],
  ['render.mjs', ofRender],
]) {
  test(`${name} takes Helm 4 and refuses Helm 3`, () => {
    const four = 'v4.3.3+gcd79a89';
    assert.equal(assertHelm({ run: answers(four) }), four);
    assert.throws(
      () => assertHelm({ run: answers('v3.22.1+gd6c1a0e') }),
      /unsupported helm version: v3\.22\.1/,
    );
  });
}
