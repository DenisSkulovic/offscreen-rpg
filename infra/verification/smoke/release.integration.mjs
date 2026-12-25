import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { test } from 'vitest';

import { confinedPath } from '../confined-path.fixture.mjs';

test('release.sh refuses foreign probe namespace label before fixtures', () => {
  const { root, env } = confinedPath((dir) => ({
    kind: `[[ "$*" == "get clusters" ]] || exit 2
echo offscreen-release`,
    docker: `[[ "$*" == ps* ]] || exit 2
echo "offscreen-release-control-plane 127.0.0.1:6443->6443/tcp"`,
    kubectl: `case "$*" in
  *"get-contexts"*) echo kind-offscreen-release ;;
  *"get namespace "*jsonpath*lab*) echo foreign ;;
  *"get namespace lab-"*) echo "namespace/lab" ;;
  *) echo "$*" >>"${dir}/other-calls" ;;
esac`,
  }));
  const result = spawnSync(
    'bash',
    [fileURLToPath(new URL('./release.sh', import.meta.url))],
    { encoding: 'utf8', env },
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /foreign or missing lab label/);
  assert.ok(!existsSync(join(root, 'other-calls')));
});
