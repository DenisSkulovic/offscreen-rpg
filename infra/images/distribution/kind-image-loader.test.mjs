import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import {
  ensureAgentArtifact,
  ensureApiFoundationArtifact,
  readAgentBundleEvidence,
  ensureKindImage,
  manifestConfigDigestFromObject,
  normalizeNodeArchitecture,
  parseCtrDigest,
  readKindImageIdentity,
  resolveManifestDigestFromIndex,
  sortKindNodes,
  validateRefForProfile,
  verifyAdmittedApiImage,
} from './kind-image-loader.mjs';

const CONFIG_A =
  'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const CONFIG_B =
  'sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const MANIFEST_M =
  'sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc';
const MANIFEST_N =
  'sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd';
const TARGET_T =
  'sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
const TARGET_U =
  'sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff';
const INDEX_I =
  'sha256:1111111111111111111111111111111111111111111111111111111111111111';
const RELEASE_REF = 'offscreen-lab-app-release-api:turn02';
const RELEASE_CTR = 'docker.io/library/offscreen-lab-app-release-api:turn02';
const NODE_CP = 'offscreen-release-control-plane';
const NODE_WORKER = 'offscreen-release-worker';

/**
 * @param {string} configDigest
 */
function ociManifestJson(configDigest) {
  return JSON.stringify({
    mediaType: 'application/vnd.oci.image.manifest.v1+json',
    config: { digest: configDigest },
  });
}

/**
 * @param {Array<{ digest: string, os?: string, architecture?: string, artifactType?: string, mediaType?: string }>} entries
 */
function ociIndexJson(entries) {
  return JSON.stringify({
    mediaType: 'application/vnd.oci.image.index.v1+json',
    manifests: entries.map((entry) => ({
      mediaType:
        entry.mediaType ?? 'application/vnd.oci.image.manifest.v1+json',
      digest: entry.digest,
      platform: entry.os
        ? { os: entry.os, architecture: entry.architecture ?? 'amd64' }
        : undefined,
      ...(entry.artifactType ? { artifactType: entry.artifactType } : {}),
    })),
  });
}

/**
 * @param {Record<string, Partial<Record<string, RunScript>>>} scripts
 */
function makeRunner(scripts) {
  /** @type {Array<{ command: string, args: string[] }>} */
  const calls = [];
  /**
   * @typedef {{ status?: number, stdout?: string, stderr?: string }} RunScript
   */

  const run = (command, args) => {
    calls.push({ command, args: [...args] });
    const key = scripts[command]?.[args.join('\0')];
    if (key) {
      return {
        status: key.status ?? 0,
        stdout: key.stdout ?? '',
        stderr: key.stderr ?? '',
        signal: null,
      };
    }
    const joined = args.join('\0');
    const prefixKey = Object.keys(scripts[command] ?? {}).find((candidate) => {
      if (candidate === 'load' && command === 'kind' && args[0] === 'load') {
        return true;
      }
      return joined.startsWith(candidate);
    });
    if (prefixKey) {
      const entry = scripts[command][prefixKey];
      return {
        status: entry?.status ?? 0,
        stdout: entry?.stdout ?? '',
        stderr: entry?.stderr ?? '',
        signal: null,
      };
    }
    return { status: 1, stdout: '', stderr: 'unmocked', signal: null };
  };

  return { run, calls };
}

/**
 * @param {{
 *   controlTarget?: string | null,
 *   workerTarget?: string | null,
 *   configId?: string,
 *   hostId?: string,
 *   indexTarget?: string,
 *   indexManifest?: string,
 * }} opts
 */
function releaseNodeScripts(opts = {}) {
  const configId = opts.configId ?? CONFIG_A;
  const controlTarget = Object.hasOwn(opts, 'controlTarget')
    ? opts.controlTarget
    : TARGET_T;
  const workerTarget = Object.hasOwn(opts, 'workerTarget')
    ? opts.workerTarget
    : TARGET_T;
  const hostId = opts.hostId ?? opts.indexTarget ?? TARGET_T;
  const ctrLine = (target) =>
    target ? `${RELEASE_CTR} ${RELEASE_CTR} ${target} \n` : '';

  /** @type {Record<string, RunScript>} */
  const docker = {
    [`image\0inspect\0--format\0{{.Id}}\0${RELEASE_REF}`]: {
      stdout: `${hostId}\n`,
    },
    [`inspect\0--format\0{{index .Config.Labels "io.x-k8s.kind.cluster"}}\0${NODE_CP}`]:
      {
        stdout: 'offscreen-release\n',
      },
    [`inspect\0--format\0{{index .Config.Labels "io.x-k8s.kind.cluster"}}\0${NODE_WORKER}`]:
      {
        stdout: 'offscreen-release\n',
      },
    [`inspect\0--format\0{{.ImageManifestDescriptor.platform.os}}\0${NODE_CP}`]: { stdout: 'linux\n' },
    [`inspect\0--format\0{{.ImageManifestDescriptor.platform.architecture}}\0${NODE_CP}`]: {
      stdout: 'x86_64\n',
    },
    [`inspect\0--format\0{{.ImageManifestDescriptor.platform.os}}\0${NODE_WORKER}`]: { stdout: 'linux\n' },
    [`inspect\0--format\0{{.ImageManifestDescriptor.platform.architecture}}\0${NODE_WORKER}`]: {
      stdout: 'x86_64\n',
    },
    [`exec\0${NODE_CP}\0ctr\0-n\0k8s.io\0images\0ls`]: {
      stdout: ctrLine(controlTarget),
    },
    [`exec\0${NODE_WORKER}\0ctr\0-n\0k8s.io\0images\0ls`]: {
      stdout: ctrLine(workerTarget),
    },
  };

  /**
   * @param {string} digest
   * @param {string} body
   * @param {string[]} nodes
   */
  const addContent = (digest, body, nodes) => {
    for (const node of nodes) {
      docker[`exec\0${node}\0ctr\0-n\0k8s.io\0content\0get\0${digest}`] = {
        stdout: body,
      };
    }
  };

  if (opts.indexTarget && opts.indexManifest) {
    addContent(
      opts.indexTarget,
      ociIndexJson([
        {
          digest: opts.indexManifest,
          os: 'linux',
          architecture: 'amd64',
        },
        {
          digest: MANIFEST_N,
          artifactType: 'application/vnd.oci.attestation.v1+json',
        },
      ]),
      [NODE_CP, NODE_WORKER],
    );
    addContent(opts.indexManifest, ociManifestJson(configId), [
      NODE_CP,
      NODE_WORKER,
    ]);
    docker[`exec\0${NODE_CP}\0ctr\0-n\0k8s.io\0images\0ls`].stdout = ctrLine(
      opts.indexTarget,
    );
    docker[`exec\0${NODE_WORKER}\0ctr\0-n\0k8s.io\0images\0ls`].stdout =
      ctrLine(opts.indexTarget);
  } else {
    const manifestBody = ociManifestJson(configId);
    if (controlTarget) {
      addContent(controlTarget, manifestBody, [NODE_CP]);
    }
    if (workerTarget) {
      addContent(workerTarget, manifestBody, [NODE_WORKER]);
    }
  }

  return {
    kind: {
      'get\0nodes\0--name\0offscreen-release': {
        stdout: `node/${NODE_CP}\nnode/${NODE_WORKER}\n`,
      },
      load: { status: 0, stdout: '', stderr: '' },
    },
    docker,
  };
}

test('sortKindNodes orders control-plane before worker then lexical', () => {
  assert.deepEqual(
    sortKindNodes(
      [
        'offscreen-release-worker',
        'offscreen-release-control-plane',
        'offscreen-release-worker-b',
      ],
      'offscreen-release',
    ),
    [
      'offscreen-release-control-plane',
      'offscreen-release-worker',
      'offscreen-release-worker-b',
    ],
  );
});

test('parseCtrDigest rejects duplicate rows and malformed digests', () => {
  const ref = RELEASE_CTR;
  assert.equal(parseCtrDigest(`${ref} x ${TARGET_T}\n`, ref), TARGET_T);
  assert.throws(
    () => parseCtrDigest(`${ref} x ${TARGET_T}\n${ref} y ${TARGET_U}\n`, ref),
    /ambiguous duplicate rows/,
  );
  assert.throws(
    () => parseCtrDigest(`${ref} x sha256:bad\n`, ref),
    /malformed node digest/,
  );
});

test('normalizeNodeArchitecture maps common aliases', () => {
  assert.equal(normalizeNodeArchitecture('x86_64'), 'amd64');
  assert.equal(normalizeNodeArchitecture('aarch64'), 'arm64');
  assert.equal(normalizeNodeArchitecture('arm64'), 'arm64');
});

test('manifestConfigDigestFromObject requires manifest media type and config digest', () => {
  assert.equal(
    manifestConfigDigestFromObject({
      mediaType: 'application/vnd.oci.image.manifest.v1+json',
      config: { digest: CONFIG_A },
    }),
    CONFIG_A,
  );
  assert.throws(
    () =>
      manifestConfigDigestFromObject({
        mediaType: 'application/vnd.oci.image.index.v1+json',
        manifests: [],
      }),
    /unsupported media type/,
  );
});

test('resolveManifestDigestFromIndex excludes attestations and requires one platform match', () => {
  const index = ociIndexJson([
    { digest: MANIFEST_M, os: 'linux', architecture: 'amd64' },
    {
      digest: MANIFEST_N,
      artifactType: 'application/vnd.oci.attestation.v1+json',
    },
    { digest: TARGET_U, os: 'linux', architecture: 'arm64' },
  ]);
  assert.equal(
    resolveManifestDigestFromIndex(index, 'linux', 'x86_64'),
    MANIFEST_M,
  );
  assert.throws(
    () =>
      resolveManifestDigestFromIndex(
        ociIndexJson([
          { digest: MANIFEST_M, os: 'linux', architecture: 'arm64' },
          { digest: TARGET_U, os: 'linux', architecture: 'arm64' },
        ]),
        'linux',
        'amd64',
      ),
    /no manifest for node platform/,
  );
  assert.throws(
    () =>
      resolveManifestDigestFromIndex(
        ociIndexJson([
          { digest: MANIFEST_M, os: 'linux', architecture: 'amd64' },
          { digest: MANIFEST_N, os: 'linux', architecture: 'amd64' },
        ]),
        'linux',
        'amd64',
      ),
    /ambiguous image index manifests/,
  );
});

test('readKindImageIdentity returns null when ref absent on node', () => {
  const { run } = makeRunner(
    releaseNodeScripts({ controlTarget: null, workerTarget: null }),
  );
  assert.equal(
    readKindImageIdentity({ node: NODE_CP, ref: RELEASE_REF, run }),
    null,
  );
});

test('readKindImageIdentity resolves index to config distinct from target digest', () => {
  const { run } = makeRunner(
    releaseNodeScripts({
      indexTarget: INDEX_I,
      indexManifest: MANIFEST_M,
      configId: CONFIG_A,
    }),
  );
  const identity = readKindImageIdentity({
    node: NODE_CP,
    ref: RELEASE_REF,
    run,
  });
  assert.deepEqual(identity, {
    configId: CONFIG_A,
    manifestDigest: MANIFEST_M,
    targetDigest: INDEX_I,
  });
  assert.notEqual(identity?.targetDigest, identity?.configId);
});

test('validateRefForProfile rejects cross-profile families', () => {
  assert.equal(validateRefForProfile('release', RELEASE_REF), RELEASE_REF);
  assert.throws(
    () =>
      validateRefForProfile(
        'release',
        'offscreen-dev-workspace:union-0123456789abcdef',
      ),
    /cross-profile/,
  );
  assert.throws(
    () => validateRefForProfile('dev', RELEASE_REF),
    /cross-profile/,
  );
});

test('validateRefForProfile rejects retired legacy dev workspace tags', () => {
  assert.throws(
    () => validateRefForProfile('dev', 'offscreen-lab-dev-workspace:dxk08'),
    /not accepted for dev profile/,
  );
});

test('Docker 29 index id matches containerd target and differs from config digest', () => {
  const { run, calls } = makeRunner(
    releaseNodeScripts({
      indexTarget: INDEX_I,
      indexManifest: MANIFEST_M,
      configId: CONFIG_A,
      hostId: INDEX_I,
    }),
  );
  const receipt = ensureKindImage({
    profileId: 'release',
    ref: RELEASE_REF,
    run,
  });
  assert.equal(receipt.digest, INDEX_I);
  assert.equal(receipt.nodes[NODE_CP].targetDigest, INDEX_I);
  assert.equal(receipt.nodes[NODE_CP].manifestDigest, MANIFEST_M);
  assert.equal(receipt.nodes[NODE_CP].configId, CONFIG_A);
  assert.notEqual(receipt.nodes[NODE_CP].configId, receipt.digest);
  assert.deepEqual(receipt.loadedNodes, []);
  assert.deepEqual(receipt.reusedNodes, [NODE_CP, NODE_WORKER]);
  assert.equal(
    calls.some((call) => call.command === 'kind' && call.args[0] === 'load'),
    false,
  );
});

test('one stale worker loads only that node', () => {
  const workerCtr = { stdout: '' };
  const scripts = releaseNodeScripts({
    controlTarget: TARGET_T,
    workerTarget: null,
  });
  scripts.docker[`exec\0${NODE_WORKER}\0ctr\0-n\0k8s.io\0images\0ls`] =
    workerCtr;
  const { run, calls } = makeRunner(scripts);
  const trackingRun = (command, args) => {
    if (command === 'kind' && args[0] === 'load') {
      workerCtr.stdout = `${RELEASE_CTR} ${RELEASE_CTR} ${TARGET_T} \n`;
      scripts.docker[
        `exec\0${NODE_WORKER}\0ctr\0-n\0k8s.io\0content\0get\0${TARGET_T}`
      ] = {
        stdout: ociManifestJson(CONFIG_A),
      };
    }
    return run(command, args);
  };
  const receipt = ensureKindImage({
    profileId: 'release',
    ref: RELEASE_REF,
    run: trackingRun,
  });
  assert.deepEqual(receipt.loadedNodes, [NODE_WORKER]);
  assert.deepEqual(receipt.reusedNodes, [NODE_CP]);
  assert.equal(receipt.nodes[NODE_WORKER].targetDigest, TARGET_T);
  assert.equal(receipt.nodes[NODE_WORKER].configId, CONFIG_A);
  assert.notEqual(receipt.digest, CONFIG_A);
  assert.equal(
    calls.filter((call) => call.command === 'kind' && call.args[0] === 'load')
      .length,
    1,
  );
});

test('missing worker in inventory refuses before mutation', () => {
  const { run, calls } = makeRunner({
    kind: {
      'get\0nodes\0--name\0offscreen-release': {
        stdout: `node/${NODE_CP}\n`,
      },
      load: { status: 0 },
    },
    docker: {
      [`image\0inspect\0--format\0{{.Id}}\0${RELEASE_REF}`]: {
        stdout: `${TARGET_T}\n`,
      },
    },
  });
  assert.throws(
    () =>
      ensureKindImage({
        profileId: 'release',
        ref: RELEASE_REF,
        run,
      }),
    /node count/,
  );
  assert.equal(
    calls.some((call) => call.command === 'kind' && call.args[0] === 'load'),
    false,
  );
});

test('post-load mismatch refuses when node target digest is wrong', () => {
  const scripts = releaseNodeScripts({
    controlTarget: TARGET_T,
    workerTarget: null,
    hostId: TARGET_T,
  });
  const { run, calls } = makeRunner(scripts);
  const trackingRun = (command, args) => {
    const result = run(command, args);
    if (command === 'kind' && args[0] === 'load') {
      scripts.docker[`exec\0${NODE_WORKER}\0ctr\0-n\0k8s.io\0images\0ls`] = {
        stdout: `${RELEASE_CTR} ${RELEASE_CTR} ${TARGET_U} \n`,
      };
      scripts.docker[
        `exec\0${NODE_WORKER}\0ctr\0-n\0k8s.io\0content\0get\0${TARGET_U}`
      ] = {
        stdout: ociManifestJson(CONFIG_A),
      };
    }
    return result;
  };
  assert.throws(
    () =>
      ensureKindImage({
        profileId: 'release',
        ref: RELEASE_REF,
        run: trackingRun,
      }),
    /post-load-mismatch/,
  );
  assert.equal(
    calls.some((call) => call.command === 'kind'),
    true,
  );
});

test('changed host digest before load refuses', () => {
  let hostReads = 0;
  const workerCtr = { stdout: '' };
  const scripts = releaseNodeScripts({
    controlTarget: TARGET_T,
    workerTarget: null,
  });
  scripts.docker[`exec\0${NODE_WORKER}\0ctr\0-n\0k8s.io\0images\0ls`] =
    workerCtr;
  const { run, calls } = makeRunner(scripts);
  const trackingRun = (command, args) => {
    if (command === 'docker' && args[0] === 'image' && args[1] === 'inspect') {
      hostReads += 1;
      if (hostReads === 2) {
        return { status: 0, stdout: `${CONFIG_B}\n`, stderr: '', signal: null };
      }
    }
    return run(command, args);
  };
  assert.throws(
    () =>
      ensureKindImage({
        profileId: 'release',
        ref: RELEASE_REF,
        run: trackingRun,
      }),
    /host image digest changed before load/,
  );
  assert.equal(
    calls.some((call) => call.command === 'kind' && call.args[0] === 'load'),
    false,
  );
});

test('malformed expected digest refuses', () => {
  const { run } = makeRunner(releaseNodeScripts());
  assert.throws(
    () =>
      ensureKindImage({
        profileId: 'release',
        ref: RELEASE_REF,
        expectedDigest: 'sha256:bad',
        run,
      }),
    /malformed expected digest/,
  );
});

test('failed docker inspect refuses before load', () => {
  const scripts = releaseNodeScripts();
  scripts.docker[`exec\0${NODE_WORKER}\0ctr\0-n\0k8s.io\0images\0ls`] = {
    status: 1,
  };
  const { run, calls } = makeRunner(scripts);
  assert.throws(
    () =>
      ensureKindImage({
        profileId: 'release',
        ref: RELEASE_REF,
        run,
      }),
    /node image inspect failed/,
  );
  assert.equal(
    calls.some((call) => call.command === 'kind' && call.args[0] === 'load'),
    false,
  );
});

test('unreadable ctr content refuses before load', () => {
  const scripts = releaseNodeScripts();
  scripts.docker[
    `exec\0${NODE_WORKER}\0ctr\0-n\0k8s.io\0content\0get\0${TARGET_T}`
  ] = {
    status: 1,
  };
  const { run, calls } = makeRunner(scripts);
  assert.throws(
    () =>
      ensureKindImage({
        profileId: 'release',
        ref: RELEASE_REF,
        run,
      }),
    /node image content unreadable/,
  );
  assert.equal(
    calls.some((call) => call.command === 'kind' && call.args[0] === 'load'),
    false,
  );
});

test('foreign docker label refuses before load', () => {
  const scripts = releaseNodeScripts();
  scripts.docker[
    `inspect\0--format\0{{index .Config.Labels "io.x-k8s.kind.cluster"}}\0${NODE_WORKER}`
  ] = { stdout: 'other-cluster\n' };
  const { run, calls } = makeRunner(scripts);
  assert.throws(
    () =>
      ensureKindImage({
        profileId: 'release',
        ref: RELEASE_REF,
        run,
      }),
    /foreign cluster label/,
  );
  assert.equal(
    calls.some((call) => call.command === 'kind' && call.args[0] === 'load'),
    false,
  );
});

import { createHash } from 'node:crypto';
import { matchesRuntimeImageDigest, resolveRuntimePlatformConfig } from './kind-image-loader.mjs';

test('runtime import wrapper proves exact target by content hash, not alias name', () => {
  const expected = 'sha256:' + 'b'.repeat(64);
  const foreign = 'sha256:' + 'c'.repeat(64);
  const index = 'application/vnd.oci.image.index.v1+json';
  const node = 'offscreen-release-worker';
  const check = (children, tampered = false, scheduledNode = node) => {
    const bytes = JSON.stringify({ schemaVersion: 2, mediaType: index,
      manifests: children.map(digest => ({ mediaType: index, digest, size: 856 })) });
    const digest = 'sha256:' + createHash('sha256').update(bytes).digest('hex');
    return matchesRuntimeImageDigest({
      profileId: 'release', node: scheduledNode, observedDigest: digest,
      expectedDigest: expected, acceptedIds: [expected],
      run(command, args) {
        if (command === 'kind') return { status: 0, stdout: 'offscreen-release-control-plane\noffscreen-release-worker\n' };
        if (args[0] === 'inspect') return { status: 0, stdout: 'offscreen-release' };
        if (args[0] === 'exec' && args.at(-1) === digest) return { status: 0, stdout: tampered ? bytes + ' ' : bytes };
        return { status: 1, stdout: '' };
      },
    });
  };
  assert.equal(check([expected]), true);
  assert.equal(check([foreign]), false);
  assert.equal(check([expected, foreign]), false);
  assert.equal(check([expected], true), false);
  assert.equal(check([expected], false, 'offscreen-dev-worker'), false);
});

import { releaseGenerationRef } from './kind-image-loader.mjs';
test('release generation references use full digest and preserve repository family', () => {
  const d = 'sha256:' + 'a'.repeat(64);
  const alias = 'offscreen-lab-content-bootstrap:boot02';
  const generation = releaseGenerationRef(alias, d);
  assert.equal(generation, 'offscreen-lab-content-bootstrap:sha256-' + 'a'.repeat(64));
  assert.equal(validateRefForProfile('release', generation), generation);
  assert.throws(() => validateRefForProfile('dev', generation));
  assert.throws(() => releaseGenerationRef(alias, 'sha256:bad'));
  assert.notEqual(generation, releaseGenerationRef(alias, 'sha256:' + 'b'.repeat(64)));
});

test('historical import wrapper accepts identical executable config across packaging generations', () => {
  const blobs = new Map();
  const blob = body => {
    const raw = JSON.stringify(body);
    const digest = 'sha256:' + createHash('sha256').update(raw).digest('hex');
    blobs.set(digest, raw);
    return digest;
  };
  const index = 'application/vnd.oci.image.index.v1+json';
  const manifest = 'application/vnd.oci.image.manifest.v1+json';
  const config = 'sha256:' + 'a'.repeat(64);
  const makeManifest = id => blob({ schemaVersion: 2, mediaType: manifest, config: { digest: id }, layers: [] });
  const m = makeManifest(config);
  const target = (annotation, digest = m) => blob({ schemaVersion: 2, mediaType: index,
    annotations: { generation: annotation }, manifests: [{ mediaType: manifest, digest, platform: { os: 'linux', architecture: 'amd64' } }] });
  const expected = target('current');
  const historical = target('previous');
  const wrap = digest => blob({ schemaVersion: 2, mediaType: index, manifests: [{ mediaType: index, digest }] });
  const run = (command, args) => {
    if (command === 'kind') return { status: 0, stdout: NODE_CP + '\n' + NODE_WORKER };
    if (args[0] === 'inspect') return { status: 0, stdout: args[2].includes('architecture') ? 'amd64' : args[2].includes('.os') ? 'linux' : 'offscreen-release' };
    const raw = blobs.get(args.at(-1));
    return { status: raw === undefined ? 1 : 0, stdout: raw ?? '' };
  };
  const check = observedDigest => matchesRuntimeImageDigest({ profileId: 'release', node: NODE_WORKER,
    observedDigest, expectedDigest: expected, acceptedIds: [expected, config, m], run });
  assert.equal(check(wrap(historical)), true);
  assert.equal(check(wrap(target('foreign', makeManifest('sha256:' + 'b'.repeat(64))))), false);
  const tampered = wrap(historical);
  blobs.set(tampered, blobs.get(tampered) + ' ');
  assert.equal(check(tampered), false);
});


test('two missing dev nodes share one export and import sequentially with exact digest proof', () => {
  const ref = 'offscreen-dev-workspace:union-0123456789abcdef';
  const nodes = ['offscreen-dev-control-plane', 'offscreen-dev-worker'];
  const loaded = new Set();
  const calls = [];
  const run = (command, args) => {
    calls.push([command, ...args]);
    const ok = stdout => ({status:0, stdout:stdout ?? '', stderr:''});
    if (command === 'kind' && args[0] === 'get') return ok(nodes.join('\n'));
    if (command === 'docker' && args[0] === 'inspect') return ok('offscreen-dev');
    if (command === 'docker' && args[0] === 'image' && args[1] === 'inspect') return ok(TARGET_T);
    if (command === 'docker' && args[0] === 'image' && args[1] === 'save') return ok();
    if (command === 'kind' && args[0] === 'load' && args[1] === 'image-archive') {
      loaded.add(args.at(-1)); return ok();
    }
    if (command === 'docker' && args[0] === 'exec' && args.includes('ls')) {
      return ok(loaded.has(args[1]) ? 'docker.io/library/' + ref + ' x ' + TARGET_T : '');
    }
    if (command === 'docker' && args[0] === 'exec' && args.includes('get')) return ok(ociManifestJson(CONFIG_A));
    throw Error('unexpected command ' + command + ' ' + args.join(' '));
  };
  const receipt = ensureKindImage({profileId:'dev',ref,expectedDigest:TARGET_T,run});
  assert.deepEqual(receipt.loadedNodes,nodes);
  const saves = calls.filter(c => c[0] === 'docker' && c[2] === 'save');
  const imports = calls.filter(c => c[0] === 'kind' && c[1] === 'load');
  assert.equal(saves.length,1);
  assert.equal(imports.length,2);
  assert.equal(imports[0][3],imports[1][3]);
  assert.deepEqual(imports.map(c=>c.at(-1)),nodes);
});

// ---- optional agent artifact (strict all-node gate) ----
const AGENT_FP = 'a1'.repeat(32);
const AGENT_REF = `offscreen-dev-workspace:agent-${AGENT_FP}`;
const AGENT_CTR = `docker.io/library/${AGENT_REF}`;
const DEV_CP = 'offscreen-dev-control-plane';
const DEV_WORKER = 'offscreen-dev-worker';
const BUNDLE_SHA = '9'.repeat(64);

const agentReceipt = (over = {}) => ({
  format: 1,
  bundleSha256: BUNDLE_SHA,
  bundleBytes: 42,
  workflowsPath: 'workloads/storyteller/workflow.js',
  pins: { ai: '7.0.183', zod: '4.6.7' },
  resolved: { ai: '/app/node_modules/ai', zod: '/app/node_modules/zod' },
  pluginSnapshot: 'snap-1',
  ...over,
});
const agentEvidence = ({ computed = {}, stored = {}, sha = BUNDLE_SHA, bytes = 42 } = {}) => ({
  sha,
  bytes,
  computed: agentReceipt(computed),
  stored: agentReceipt(stored),
});

/**
 * Stateful fake. mapping values: null (absent), a digest, 'unreadable',
 * 'duplicate', 'malformed'. Tracks every mutating command.
 */
function agentRunner(initial, hooks = {}) {
  const mapping = { [DEV_CP]: initial.cp ?? null, [DEV_WORKER]: initial.worker ?? null };
  const configs = { [TARGET_T]: CONFIG_A, [TARGET_U]: CONFIG_A }; // same config, different target
  const calls = [];
  const bundle = initial.bundle ?? agentEvidence();
  const host = initial.host ?? TARGET_T;
  const label = initial.label ?? AGENT_FP;
  const ok = (stdout = '') => ({ status: 0, stdout, stderr: '', signal: null });
  const fail = () => ({ status: 1, stdout: '', stderr: 'x', signal: null });
  const run = (command, args) => {
    calls.push({ command, args: [...args] });
    if (hooks.before) hooks.before(command, args, mapping);
    const joined = args.join('\0');
    if (command === 'kind' && args[0] === 'get') return ok(`${DEV_CP}\n${DEV_WORKER}\n`);
    if (command === 'kind' && args[0] === 'load') {
      const node = args[args.indexOf('--nodes') + 1];
      mapping[node] = host;
      return ok();
    }
    if (command !== 'docker') return fail();
    if (args[0] === 'inspect' && args[2]?.includes('io.x-k8s.kind.cluster')) return ok('offscreen-dev\n');
    if (args[0] === 'image' && args[1] === 'inspect' && args[3]?.includes('offscreen.fingerprint')) return ok(`${label}\n`);
    if (args[0] === 'image' && args[1] === 'inspect') return ok(`${host}\n`);
    if (args[0] === 'image' && args[1] === 'save') return ok();
    if (args[0] === 'run') return bundle === 'fail' ? fail() : ok(typeof bundle === 'string' ? bundle : JSON.stringify(bundle));
    if (args[0] === 'exec' && joined.endsWith('images\0ls')) {
      const value = mapping[args[1]];
      if (value === 'unreadable') return fail();
      if (value === null) return ok('');
      if (value === 'duplicate') return ok(`${AGENT_CTR} x ${TARGET_T} \n${AGENT_CTR} x ${TARGET_T} \n`);
      if (value === 'malformed') return ok(`${AGENT_CTR} x not-a-digest \n`);
      return ok(`${AGENT_CTR} ${AGENT_CTR} ${value} \n`);
    }
    if (args[0] === 'exec' && joined.includes('content\0get')) {
      return ok(ociManifestJson(configs[args[args.length - 1]] ?? CONFIG_A));
    }
    return fail();
  };
  return { run, calls, mapping };
}
const mutating = (calls) =>
  calls.filter(
    (c) =>
      (c.command === 'kind' && c.args[0] === 'load') ||
      (c.command === 'docker' && (c.args[0] === 'image' && (c.args[1] === 'save' || c.args[1] === 'tag'))),
  );
const agentArgs = (run, extra = {}) => ({ ref: AGENT_REF, fingerprint: AGENT_FP, expectedDigest: TARGET_T, run, ...extra });

test('agent ref is dev-only, exact and never a release or short ref', () => {
  assert.equal(validateRefForProfile('dev', AGENT_REF), AGENT_REF);
  assert.throws(() => validateRefForProfile('release', AGENT_REF), /cross-profile/);
  for (const bad of [
    'offscreen-dev-workspace:agent-' + 'a'.repeat(16),
    'offscreen-dev-workspace:agent-' + 'A'.repeat(64),
    'offscreen-dev-workspace:agent-' + AGENT_FP + '0',
    'offscreen-dev-workspace:agent-dev-1',
    'evil/offscreen-dev-workspace:agent-' + AGENT_FP,
  ]) {
    assert.throws(() => validateRefForProfile('dev', bad), /refusing ref/);
  }
});

test('agent artifact: absent on both nodes imports, verifies, and returns one receipt', () => {
  const { run, calls, mapping } = agentRunner({});
  const result = ensureAgentArtifact(agentArgs(run));
  assert.deepEqual(Object.keys(result).sort(), ['bundleSha256', 'digest', 'fingerprint', 'nodes', 'ref']);
  assert.equal(result.digest, TARGET_T);
  assert.equal(result.bundleSha256, BUNDLE_SHA);
  assert.equal(result.nodes[DEV_WORKER].targetDigest, TARGET_T);
  assert.equal(result.nodes[DEV_WORKER].configId, CONFIG_A);
  assert.notEqual(result.nodes[DEV_WORKER].configId, result.digest);
  assert.equal(mapping[DEV_CP], TARGET_T);
  assert.equal(mutating(calls).filter((c) => c.args[0] === 'load').length, 2);
  const runCall = calls.find((c) => c.args[0] === 'run');
  assert.deepEqual(runCall.args.slice(0, 9), ['run', '--rm', '--pull', 'never', '--network', 'none', '--read-only', '--entrypoint', 'node']);
  assert.ok(runCall.args.includes(TARGET_T));
});

test('agent artifact: exact reuse on both nodes loads nothing', () => {
  const { run, calls } = agentRunner({ cp: TARGET_T, worker: TARGET_T });
  const result = ensureAgentArtifact(agentArgs(run));
  assert.equal(mutating(calls).length, 0);
  assert.equal(result.digest, TARGET_T);
});

test('agent artifact: second node same configId but different targetDigest refuses before any export/import', () => {
  // first node truly absent, second conflicting
  const { run, calls, mapping } = agentRunner({ cp: null, worker: TARGET_U });
  assert.throws(() => ensureAgentArtifact(agentArgs(run)), /agent-node-target-conflict node=offscreen-dev-worker/);
  assert.equal(mutating(calls).length, 0);
  assert.equal(mapping[DEV_CP], null);
});

test('agent artifact: first node conflict also refuses before any mutation', () => {
  const { run, calls } = agentRunner({ cp: TARGET_U, worker: TARGET_T });
  assert.throws(() => ensureAgentArtifact(agentArgs(run)), /agent-node-target-conflict/);
  assert.equal(mutating(calls).length, 0);
});

for (const bad of ['unreadable', 'duplicate', 'malformed']) {
  test(`agent artifact: ${bad} node inventory refuses before any mutation`, () => {
    const { run, calls } = agentRunner({ cp: null, worker: bad });
    assert.throws(() => ensureAgentArtifact(agentArgs(run)));
    assert.equal(mutating(calls).length, 0);
  });
}

test('agent artifact: missing node in the kind inventory refuses before any mutation', () => {
  const { run, calls } = agentRunner({});
  const partial = (command, args) =>
    command === 'kind' && args[0] === 'get' ? { status: 0, stdout: `${DEV_CP}\n`, stderr: '' } : run(command, args);
  assert.throws(() => ensureAgentArtifact(agentArgs(partial)), /kind node count/);
  assert.equal(mutating(calls).length, 0);
});

test('agent artifact: mapping that changes before an import is never overwritten', () => {
  let swapped = false;
  const { run, calls, mapping } = agentRunner({}, {
    before(command, args, map) {
      // once the first import completed, a foreign target appears on the second node
      if (!swapped && command === 'kind' && args[0] === 'load') return;
      if (!swapped && map[DEV_CP] === TARGET_T && command === 'docker' && args[0] === 'image' && args[1] === 'inspect' && !args[3]?.includes('offscreen')) {
        swapped = true;
        map[DEV_WORKER] = TARGET_U;
      }
    },
  });
  assert.throws(() => ensureAgentArtifact(agentArgs(run)), /agent-node-target-conflict node=offscreen-dev-worker/);
  assert.equal(mapping[DEV_WORKER], TARGET_U);
  assert.equal(mutating(calls).filter((c) => c.args[0] === 'load').length, 1);
});

test('agent artifact: label, digest, bundle and receipt mismatches refuse before distribution', () => {
  const cases = [
    [{ label: 'b'.repeat(64) }, /label mismatch/],
    [{ host: TARGET_U }, /expected digest does not match/],
    [{ bundle: 'fail' }, /unreadable from image/],
    [{ bundle: agentEvidence({ stored: { bundleSha256: '8'.repeat(64) } }) }, /hash mismatch/],
    [{ bundle: agentEvidence({ stored: { pins: { ai: '7.0.1', zod: '4.6.7' } } }) }, /receipt fields mismatch/],
    [{ bundle: 'not json' }, /malformed/],
  ];
  for (const [initial, pattern] of cases) {
    const { run, calls } = agentRunner(initial);
    assert.throws(() => ensureAgentArtifact(agentArgs(run)), pattern);
    assert.equal(mutating(calls).length, 0);
  }
});

test('agent artifact: foreign, release or fingerprint-mismatched refs refuse with no command', () => {
  for (const ref of [RELEASE_REF, 'offscreen-dev-workspace:union-0123456789abcdef', `offscreen-dev-workspace:agent-${'b'.repeat(64)}`]) {
    const { run, calls } = agentRunner({});
    assert.throws(() => ensureAgentArtifact(agentArgs(run, { ref })));
    assert.equal(calls.length, 0);
  }
  assert.throws(() => readAgentBundleEvidence({ ref: 'offscreen-dev-workspace:union-0123456789abcdef', run: () => ({ status: 0, stdout: '' }) }), /not an exact agent ref/);
});

test('default dev union ref semantics are unchanged by the agent gate', () => {
  // A union ref with a conflicting node target keeps the existing reload behavior.
  assert.equal(validateRefForProfile('dev', 'offscreen-dev-workspace:union-0123456789abcdef'), 'offscreen-dev-workspace:union-0123456789abcdef');
  assert.equal(validateRefForProfile('dev', 'offscreen-dev-workspace:dev-2-web'), 'offscreen-dev-workspace:dev-2-web');
});

// ---- shared runtime platform-config resolver (DER-E1 native image equivalence) ----
function devImageWorld() {
  const blobs = new Map();
  const blob = body => {
    const raw = JSON.stringify(body);
    const digest = 'sha256:' + createHash('sha256').update(raw).digest('hex');
    blobs.set(digest, raw);
    return digest;
  };
  const index = 'application/vnd.oci.image.index.v1+json';
  const manifest = 'application/vnd.oci.image.manifest.v1+json';
  const platform = { os: 'linux', architecture: 'amd64' };
  const makeManifest = config => blob({ schemaVersion: 2, mediaType: manifest, config: { digest: config }, layers: [] });
  const makeIndex = (annotation, ...manifests) => blob({ schemaVersion: 2, mediaType: index, annotations: { g: annotation },
    manifests: manifests.map(digest => ({ mediaType: manifest, digest, platform })) });
  const wrap = digest => blob({ schemaVersion: 2, mediaType: index, manifests: [{ mediaType: index, digest }] });
  const run = (command, args) => {
    if (command === 'kind') return { status: 0, stdout: 'offscreen-dev-control-plane\noffscreen-dev-worker\n' };
    if (args[0] === 'inspect') return { status: 0, stdout: args[2].includes('architecture') ? 'amd64' : args[2].includes('.os') ? 'linux' : 'offscreen-dev' };
    const raw = blobs.get(args.at(-1));
    return { status: raw === undefined ? 1 : 0, stdout: raw ?? '' };
  };
  return { blobs, makeManifest, makeIndex, wrap, run };
}

test('resolveRuntimePlatformConfig resolves an import wrapper over a different packaging index to the same platform config', () => {
  const w = devImageWorld();
  const config = 'sha256:' + 'f'.repeat(64);
  const manifest = w.makeManifest(config);
  const admittedTarget = w.makeIndex('admitted', manifest);
  const wrapper = w.wrap(w.makeIndex('previous', manifest));
  const resolve = (digest, node = 'offscreen-dev-worker') => resolveRuntimePlatformConfig({ profileId: 'dev', node, digest, run: w.run });
  assert.equal(resolve(wrapper), config);
  assert.equal(resolve(admittedTarget), config);
  assert.equal(resolve(manifest), config);
  // a different executable config never resolves to the admitted one
  const other = w.wrap(w.makeIndex('other', w.makeManifest('sha256:' + 'e'.repeat(64))));
  assert.notEqual(resolve(other), config);
  assert.equal(resolve(other), 'sha256:' + 'e'.repeat(64));
  // foreign/unknown node, malformed digest, missing content
  assert.equal(resolve(wrapper, 'offscreen-release-worker'), null);
  assert.equal(resolve(wrapper, 'other-node'), null);
  assert.equal(resolve('sha256:bad'), null);
  assert.equal(resolve('sha256:' + '1'.repeat(64)), null);
  // corrupted bytes fail the hash check
  w.blobs.set(wrapper, w.blobs.get(wrapper) + ' ');
  assert.equal(resolve(wrapper), null);
});

test('resolveRuntimePlatformConfig refuses an ambiguous platform and an artifact descriptor', () => {
  const w = devImageWorld();
  const m1 = w.makeManifest('sha256:' + 'a'.repeat(64));
  const m2 = w.makeManifest('sha256:' + 'b'.repeat(64));
  const ambiguous = w.makeIndex('ambiguous', m1, m2);
  const resolve = digest => resolveRuntimePlatformConfig({ profileId: 'dev', node: 'offscreen-dev-worker', digest, run: w.run });
  assert.equal(resolve(ambiguous), null);
  const artifact = 'sha256:' + createHash('sha256').update('{"schemaVersion":2,"artifactType":"x"}').digest('hex');
  w.blobs.set(artifact, '{"schemaVersion":2,"artifactType":"x"}');
  assert.equal(resolve(artifact), null);
});

// ---- API foundation artifact (same strict all-node gate, no bundle evidence) ----
const API_FP = 'c3'.repeat(32);
const API_REF = `offscreen-dev-workspace:api-foundation-${API_FP}`;
const API_CTR = `docker.io/library/${API_REF}`;

/** agentRunner variant whose image/ctr identity is the API ref and fingerprint. */
function apiRunner(initial, hooks = {}) {
  const inner = agentRunner({ ...initial, label: initial.label ?? API_FP }, hooks);
  const run = (command, args) => {
    const result = inner.run(command, args);
    if (command === 'docker' && args[0] === 'exec' && typeof result.stdout === 'string') {
      return { ...result, stdout: result.stdout.replaceAll(AGENT_CTR, API_CTR) };
    }
    return result;
  };
  return { ...inner, run };
}
const apiArgs = (run, extra = {}) => ({ ref: API_REF, fingerprint: API_FP, expectedDigest: TARGET_T, run, ...extra });

test('api ref is dev-only, exact, full hex and not an alias', () => {
  assert.equal(validateRefForProfile('dev', API_REF), API_REF);
  assert.throws(() => validateRefForProfile('release', API_REF), /cross-profile/);
  for (const bad of [
    'offscreen-dev-workspace:api-foundation-' + 'c'.repeat(16),
    'offscreen-dev-workspace:api-foundation-' + 'C'.repeat(64),
    API_REF + '0',
    'offscreen-dev-workspace:api-foundation-dev-1',
    'offscreen-dev-workspace:dev-1-api-foundation',
    'evil/' + API_REF,
  ]) {
    assert.throws(() => validateRefForProfile('dev', bad), /refusing ref/);
  }
});

test('api artifact: absent on both nodes loads both, returns exactly ref/fingerprint/digest/nodes', () => {
  const { run, calls, mapping } = apiRunner({});
  const result = ensureApiFoundationArtifact(apiArgs(run));
  assert.deepEqual(Object.keys(result).sort(), ['digest', 'fingerprint', 'nodes', 'ref']);
  assert.equal('bundleSha256' in result, false);
  assert.equal(result.ref, API_REF);
  assert.equal(result.nodes[DEV_WORKER].targetDigest, TARGET_T);
  assert.notEqual(result.nodes[DEV_WORKER].configId, result.digest);
  assert.equal(mapping[DEV_CP], TARGET_T);
  assert.equal(mapping[DEV_WORKER], TARGET_T);
  assert.equal(mutating(calls).filter((c) => c.args[0] === 'load').length, 2);
  assert.equal(calls.some((c) => c.args[0] === 'run'), false, 'no bundle container run');
  assert.equal(calls.some((c) => c.args[0] === 'image' && c.args[1] === 'tag'), false, 'no alias');
});

test('api artifact: repeated hit performs zero exports, loads or tags', () => {
  const { run, calls } = apiRunner({ cp: TARGET_T, worker: TARGET_T });
  const first = ensureApiFoundationArtifact(apiArgs(run));
  const second = ensureApiFoundationArtifact(apiArgs(run));
  assert.deepEqual(second, first);
  assert.equal(mutating(calls).length, 0);
});

test('api artifact: conflict on the second node refuses before the first node is loaded', () => {
  const { run, calls, mapping } = apiRunner({ cp: null, worker: TARGET_U });
  assert.throws(() => ensureApiFoundationArtifact(apiArgs(run)), /agent-node-target-conflict node=offscreen-dev-worker/);
  assert.equal(mutating(calls).length, 0);
  assert.equal(mapping[DEV_CP], null);
  assert.equal(mapping[DEV_WORKER], TARGET_U);
});

for (const bad of ['unreadable', 'duplicate', 'malformed']) {
  test(`api artifact: ${bad} node mapping refuses before any import`, () => {
    const { run, calls } = apiRunner({ cp: null, worker: bad });
    assert.throws(() => ensureApiFoundationArtifact(apiArgs(run)));
    assert.equal(mutating(calls).length, 0);
  });
}

test('api artifact: actual target mismatch on a node refuses without overwrite', () => {
  const { run, calls, mapping } = apiRunner({ cp: TARGET_U, worker: TARGET_T });
  assert.throws(() => ensureApiFoundationArtifact(apiArgs(run)), /agent-node-target-conflict node=offscreen-dev-control-plane/);
  assert.equal(mutating(calls).length, 0);
  assert.equal(mapping[DEV_CP], TARGET_U);
});

test('api artifact: host image retargeted during export/load refuses before import', () => {
  let saved = false;
  const { run, calls, mapping } = apiRunner({}, {
    before(command, args) {
      if (command === 'docker' && args[0] === 'image' && args[1] === 'save') saved = true;
    },
  });
  const retargeting = (command, args) => {
    const out = run(command, args);
    if (saved && command === 'docker' && args[0] === 'image' && args[1] === 'inspect' && !args[3]?.includes('offscreen')) {
      return { status: 0, stdout: `${TARGET_U}\n`, stderr: '' };
    }
    return out;
  };
  assert.throws(() => ensureApiFoundationArtifact(apiArgs(retargeting)), /host image digest changed before load/);
  assert.equal(calls.filter((c) => c.command === 'kind' && c.args[0] === 'load').length, 0);
  assert.equal(mapping[DEV_CP], null);
});

test('api artifact: host retarget after the last load is caught by the final host recheck', () => {
  let loads = 0;
  const { run } = apiRunner({});
  const wrapped = (command, args) => {
    if (command === 'kind' && args[0] === 'load') loads += 1;
    if (loads === 2 && command === 'docker' && args[0] === 'image' && args[1] === 'inspect' && !args[3]?.includes('offscreen')) {
      return { status: 0, stdout: `${TARGET_U}\n`, stderr: '' };
    }
    return run(command, args);
  };
  assert.throws(() => ensureApiFoundationArtifact(apiArgs(wrapped)), /host image digest changed/);
});

test('api artifact: label, digest and fingerprint mismatches refuse before distribution', () => {
  for (const [initial, pattern] of [
    [{ label: 'b'.repeat(64) }, /label mismatch/],
    [{ host: TARGET_U }, /expected digest does not match/],
  ]) {
    const { run, calls } = apiRunner(initial);
    assert.throws(() => ensureApiFoundationArtifact(apiArgs(run)), pattern);
    assert.equal(mutating(calls).length, 0);
  }
  const { run, calls } = apiRunner({});
  assert.throws(() => ensureApiFoundationArtifact(apiArgs(run, { expectedDigest: 'abc' })), /malformed expected digest/);
  assert.equal(mutating(calls).length, 0);
});

test('api artifact: release, agent, union and fingerprint-mismatched refs refuse with no command', () => {
  for (const ref of [
    RELEASE_REF,
    AGENT_REF,
    'offscreen-dev-workspace:union-0123456789abcdef',
    'offscreen-dev-workspace:dev-2-api',
    `offscreen-dev-workspace:api-foundation-${'b'.repeat(64)}`,
  ]) {
    const { run, calls } = apiRunner({});
    assert.throws(() => ensureApiFoundationArtifact(apiArgs(run, { ref })));
    assert.equal(calls.length, 0);
  }
  const { run, calls } = apiRunner({});
  assert.throws(() => ensureApiFoundationArtifact(apiArgs(run, { fingerprint: 'b'.repeat(64) })), /does not match fingerprint/);
  assert.equal(calls.length, 0);
});

test('api CLI requires exact arity and refuses before any docker command', () => {
  const loader = new URL('./kind-image-loader.mjs', import.meta.url).pathname;
  for (const extra of [[], [API_REF], [API_REF, API_FP], [API_REF, API_FP, TARGET_T, 'extra']]) {
    const result = spawnSync(process.execPath, [loader, 'api-foundation-artifact', ...extra], { encoding: 'utf8', env: { ...process.env, PATH: '/nonexistent' } });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /usage: api-foundation-artifact/);
    assert.equal(result.stdout, '');
  }
});

// ---- API-E1-14: verifyAdmittedApiImage (fresh read-only per-node proof) ----
const VA_API_FP = 'b2'.repeat(32);
const VA_API_REF = `offscreen-dev-workspace:api-foundation-${VA_API_FP}`;
const VA_API_CTR = `docker.io/library/${VA_API_REF}`;

/** agentRunner re-skinned for the api ref (same node/host fake). */
function vaRunner(initial = {}) {
  const base = agentRunner({ cp: TARGET_T, worker: TARGET_T, label: VA_API_FP, ...initial });
  const run = (command, args) => {
    const r = base.run(command, args);
    return typeof r.stdout === 'string' ? { ...r, stdout: r.stdout.split(AGENT_CTR).join(VA_API_CTR) } : r;
  };
  return { ...base, run };
}
const vaStored = (over = {}) => {
  const node = { configId: CONFIG_A, manifestDigest: undefined, targetDigest: TARGET_T, ...over };
  return node;
};
function vaBinding(run, over = {}) {
  // learn the exact per-node identity the fake reports
  const nodes = {};
  for (const n of [DEV_CP, DEV_WORKER]) {
    const id = readKindImageIdentity({ node: n, ref: VA_API_REF, run });
    nodes[n] = { configId: id.configId, manifestDigest: id.manifestDigest, targetDigest: id.targetDigest };
  }
  return { ref: VA_API_REF, fingerprint: VA_API_FP, digest: TARGET_T, nodes, ...over };
}

test('verifyAdmittedApiImage: exact match returns {ref,fingerprint,digest,nodes} and mutates nothing', () => {
  const { run, calls } = vaRunner();
  const binding = vaBinding(run);
  const out = verifyAdmittedApiImage(binding, { run });
  assert.deepEqual(Object.keys(out).sort(), ['digest', 'fingerprint', 'nodes', 'ref']);
  assert.equal(out.ref, VA_API_REF);
  assert.equal(out.digest, TARGET_T);
  assert.deepEqual(Object.keys(out.nodes).sort(), [DEV_CP, DEV_WORKER].sort());
  assert.equal(out.nodes[DEV_WORKER].targetDigest, TARGET_T);
  assert.deepEqual(out.nodes, binding.nodes);
  assert.equal(mutating(calls).length, 0);
});

test('verifyAdmittedApiImage: fingerprint/ref mismatch and malformed binding refuse before any docker call', () => {
  const { run, calls } = vaRunner();
  const good = vaBinding(run);
  const before = calls.length;
  assert.throws(() => verifyAdmittedApiImage(null, { run }), /malformed binding/);
  assert.throws(() => verifyAdmittedApiImage({ ...good, fingerprint: 'c3'.repeat(32) }, { run }), /does not match fingerprint/);
  assert.throws(() => verifyAdmittedApiImage({ ...good, ref: `offscreen-dev-workspace:api-foundation-${'d4'.repeat(32)}` }, { run }), /does not match fingerprint/);
  assert.throws(() => verifyAdmittedApiImage({ ...good, digest: 'sha256:short' }, { run }), /malformed digest/);
  assert.throws(() => verifyAdmittedApiImage({ ...good, nodes: null }, { run }), /malformed node map/);
  assert.throws(() => verifyAdmittedApiImage({ ...good, nodes: [] }, { run }), /malformed node map/);
  assert.equal(calls.length, before);
});

test('verifyAdmittedApiImage: agent and release refs are refused', () => {
  const { run } = vaRunner();
  const good = vaBinding(run);
  assert.throws(() => verifyAdmittedApiImage({ ...good, ref: AGENT_REF, fingerprint: AGENT_FP }, { run }));
  assert.throws(() => verifyAdmittedApiImage({ ...good, ref: `offscreen-workspace:api-foundation-${VA_API_FP}` }, { run }));
});

test('verifyAdmittedApiImage: node set mismatch refuses (missing and extra stored node)', () => {
  const { run } = vaRunner();
  const good = vaBinding(run);
  const missing = { ...good, nodes: { [DEV_CP]: good.nodes[DEV_CP] } };
  assert.throws(() => verifyAdmittedApiImage(missing, { run }), /node set mismatch/);
  const extra = { ...good, nodes: { ...good.nodes, 'offscreen-dev-worker2': good.nodes[DEV_WORKER] } };
  assert.throws(() => verifyAdmittedApiImage(extra, { run }), /node set mismatch/);
});

test('verifyAdmittedApiImage: per-node identity mismatch or malformed stored node refuses', () => {
  const { run } = vaRunner();
  const good = vaBinding(run);
  for (const field of ['configId', 'manifestDigest', 'targetDigest']) {
    const nodes = structuredClone(good.nodes);
    nodes[DEV_WORKER][field] = `sha256:${'0'.repeat(64)}`;
    assert.throws(() => verifyAdmittedApiImage({ ...good, nodes }, { run }), /node mismatch node=offscreen-dev-worker/, field);
  }
  const bad = structuredClone(good.nodes);
  bad[DEV_CP].configId = 'nope';
  assert.throws(() => verifyAdmittedApiImage({ ...good, nodes: bad }, { run }), /malformed stored node/);
  // node image drifted to another target
  const drift = vaRunner({ cp: TARGET_T, worker: TARGET_U });
  assert.throws(() => verifyAdmittedApiImage(good, { run: drift.run }), /node mismatch/);
  // node image absent
  const absent = vaRunner({ cp: TARGET_T, worker: null });
  assert.throws(() => verifyAdmittedApiImage(good, { run: absent.run }), /node mismatch/);
});

test('verifyAdmittedApiImage: host digest or label mismatch refuses', () => {
  const { run } = vaRunner();
  const good = vaBinding(run);
  const hostDrift = vaRunner({ host: TARGET_U });
  assert.throws(() => verifyAdmittedApiImage(good, { run: hostDrift.run }));
  const labelDrift = vaRunner({ label: 'c3'.repeat(32) });
  assert.throws(() => verifyAdmittedApiImage(good, { run: labelDrift.run }));
});
