// Specification tests of the local Kind cluster: infra/kind/REQUIREMENTS.md (KND).
// They inspect the configuration offline; no cluster is created.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const unit = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const repo = join(unit, '../..');
const kubernetes = join(repo, 'infra/kubernetes');
const NOT_BUILT = (id) => ({ todo: `${id} (not built)` });

const config = () => parse(readFileSync(join(unit, 'cluster.yaml'), 'utf8'));
const kindValues = () =>
  parse(readFileSync(join(kubernetes, 'environments/kind.yaml'), 'utf8'));

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else yield path;
  }
}

test(
  'KND-2 the node image is pinned by version and digest, within the supported range',
  NOT_BUILT('KND-2'),
  () => {
    const supported = parse(
      readFileSync(join(kubernetes, 'charts/storyhand/Chart.yaml'), 'utf8'),
    ).kubeVersion;
    const min = Number(/>=\s*1\.(\d+)/.exec(supported)?.[1]);
    const below = Number(/<\s*1\.(\d+)/.exec(supported)?.[1]);
    for (const node of config().nodes) {
      const match = /^kindest\/node:v1\.(\d+)\.\d+@sha256:[0-9a-f]{64}$/.exec(
        node.image,
      );
      assert.ok(match, `pinned node image: ${node.image}`);
      const minor = Number(match[1]);
      assert.ok(
        minor >= min && minor < below,
        `1.${minor} within ${supported}`,
      );
    }
  },
);

test(
  'KND-4 nodes pull from the local registry; nothing loads images onto nodes',
  NOT_BUILT('KND-4'),
  () => {
    assert.match(
      JSON.stringify(config().containerdConfigPatches ?? []),
      /config_path/,
    );
    for (const dir of ['infra', 'scripts', 'docs']) {
      for (const path of files(join(repo, dir))) {
        if (!/\.(sh|mjs|md|ya?ml)$/.test(path) || path.includes('/archive/'))
          continue;
        assert.doesNotMatch(
          readFileSync(path, 'utf8'),
          /kind load/,
          relative(repo, path),
        );
      }
    }
  },
);

test(
  'KND-5 the API server and every published port bind to loopback',
  NOT_BUILT('KND-5'),
  () => {
    const c = config();
    assert.equal(c.networking?.apiServerAddress, '127.0.0.1');
    for (const node of c.nodes) {
      for (const mapping of node.extraPortMappings ?? []) {
        assert.equal(mapping.listenAddress, '127.0.0.1');
      }
    }
    const registry = readFileSync(join(unit, 'registry.sh'), 'utf8');
    assert.match(registry, /-p\s+["']?127\.0\.0\.1:/);
  },
);

test(
  'KND-6 one published port maps to the Gateway NodePort of the Kind environment',
  NOT_BUILT('KND-6'),
  () => {
    const mappings = config().nodes.flatMap((n) => n.extraPortMappings ?? []);
    assert.equal(mappings.length, 1);
    const values = kindValues();
    assert.equal(values.gateway.service.type, 'NodePort');
    assert.equal(mappings[0].containerPort, values.gateway.service.nodePort);
  },
);

test(
  'KND-7 the cluster name appears only in this unit and the Kind environment',
  NOT_BUILT('KND-7'),
  () => {
    const name = config().name;
    assert.ok(name);
    const kindEnvironment = join(kubernetes, 'environments/kind.yaml');
    for (const path of files(kubernetes)) {
      if (path === kindEnvironment) continue;
      assert.ok(
        !readFileSync(path, 'utf8').includes(name),
        relative(repo, path),
      );
    }
  },
);
