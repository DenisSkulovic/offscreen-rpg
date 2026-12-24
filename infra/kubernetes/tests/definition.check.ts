// Static check of the release definition's own files: infra/kubernetes/REQUIREMENTS.md (KUB).
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { test } from 'vitest';
import { parse } from 'yaml';
import { z } from 'zod';

const root = join(import.meta.dirname, '..');
const read = (file: string) => readFileSync(join(root, file), 'utf8');
// Everything that environments share: only their own values files may name a cluster (KUB-2).
const shared = globSync('**/*.{yml,yaml,tpl,gotmpl}', { cwd: root }).filter(
  (file) => !file.startsWith('environments/'),
);

test.each([
  /\bkind-[a-z]/i,
  /127\.0\.0\.1|localhost/,
  /local-path/,
  /amazonaws\.com|\beks\b/i,
  /imagePullPolicy:\s*Never/,
])(
  'KUB-1 shared source names no cluster, context, host address or provider: %s',
  (forbidden) => {
    assert.ok(shared.length > 0);
    assert.deepEqual(
      shared.filter((file) => forbidden.test(read(file))),
      [],
    );
  },
);

test('KUB-6 every chart declares the Kubernetes versions it supports', () => {
  const charts = shared.filter((file) => file.endsWith('Chart.yaml'));
  assert.ok(charts.length > 0, 'the definition has local charts');
  for (const file of charts) {
    const chart = z
      .object({ kubeVersion: z.string().optional() })
      .parse(parse(read(file)));
    assert.ok(chart.kubeVersion, `${file} has kubeVersion`);
  }
});
