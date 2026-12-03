#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { writeSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isatty } from 'node:tty';
import { createHash } from 'node:crypto';
import { readKindProfile } from '../../clusters/kind/manager/config.mjs';

/** @typedef {{ status: number | null, stdout: string, stderr: string, signal?: string | null }} RunResult */
/** @typedef {(command: string, args: string[], options?: { timeout?: number, maxBuffer?: number }) => RunResult} CommandRunner */

const DEFAULT_TIMEOUT_MS = 120_000;
const SHA256_RE = /^sha256:[0-9a-f]{64}$/;

const MANIFEST_MEDIA_TYPES = new Set([
  'application/vnd.oci.image.manifest.v1+json',
  'application/vnd.docker.distribution.manifest.v2+json',
]);
const INDEX_MEDIA_TYPES = new Set([
  'application/vnd.oci.image.index.v1+json',
  'application/vnd.docker.distribution.manifest.list.v2+json',
]);

const DEV_CANONICAL_RE = /^offscreen-dev-workspace:union-[0-9a-f]{16}$/;
// Optional agent artifact: exact full 64-hex fingerprint tag, dev only, no alias.
const DEV_AGENT_RE = /^offscreen-dev-workspace:agent-[0-9a-f]{64}$/;
// API foundation artifact: exact full 64-hex fingerprint tag, dev only, no alias.
const DEV_API_FOUNDATION_RE = /^offscreen-dev-workspace:api-foundation-[0-9a-f]{64}$/;
const API_FOUNDATION_REF_PREFIX = 'offscreen-dev-workspace:api-foundation-';
const DEV_SLOT_RE =
  /^offscreen-dev-workspace:dev-[1-9][0-9]*-(web|api|authority|worker)$/;
const RELEASE_PINNED = new Set([
  'offscreen-lab-content-bootstrap:boot02',
  'offscreen-lab-game-web:turn02',
  'offscreen-lab-app-release-api:turn02',
  'offscreen-lab-app-release-ga:turn02',
  'offscreen-lab-app-release-worker:turn02',
]);

const RELEASE_REPO_RES = [
  /^offscreen-lab-content-bootstrap:sha256-[a-f0-9]{64}$/,
  /^offscreen-lab-game-web:[A-Za-z0-9._-]+$/,
  /^offscreen-lab-app-release-api:[A-Za-z0-9._-]+$/,
  /^offscreen-lab-app-release-ga:[A-Za-z0-9._-]+$/,
  /^offscreen-lab-app-release-worker:[A-Za-z0-9._-]+$/,
];

/**
 * @param {string} digest
 */
export function isValidSha256Digest(digest) {
  return SHA256_RE.test(digest);
}

/**
 * @param {string} ref
 */
export function normalizeCtrRef(ref) {
  if (ref.includes('/')) {
    return ref;
  }
  return `docker.io/library/${ref}`;
}

/**
 * @param {string} profileId
 */
function assertProfileId(profileId) {
  if (profileId !== 'dev' && profileId !== 'release') {
    throw new Error(`unknown kind profile ${profileId}`);
  }
}

/**
 * @param {string} profileId
 * @param {string} ref
 */
export function validateRefForProfile(profileId, ref) {
  assertProfileId(profileId);
  if (
    typeof ref !== 'string' ||
    ref.length === 0 ||
    /[\s$`'";\\|&<>]/.test(ref)
  ) {
    throw new Error('refusing ref: malformed or unsafe ref');
  }
  const isDevFamily =
    DEV_CANONICAL_RE.test(ref) ||
    DEV_SLOT_RE.test(ref) ||
    DEV_AGENT_RE.test(ref) ||
    DEV_API_FOUNDATION_RE.test(ref);
  const isReleaseFamily =
    RELEASE_PINNED.has(ref) || RELEASE_REPO_RES.some((re) => re.test(ref));

  if (profileId === 'dev') {
    if (isDevFamily) {
      return ref;
    }
    if (isReleaseFamily) {
      throw new Error('refusing ref: cross-profile ref family');
    }
    throw new Error(`refusing ref: ${ref} is not accepted for dev profile`);
  }

  if (isDevFamily) {
    throw new Error('refusing ref: cross-profile ref family');
  }
  if (isReleaseFamily) {
    return ref;
  }
  throw new Error(`refusing ref: ${ref} is not accepted for release profile`);
}

/**
 * @param {string} ref
 * @param {CommandRunner} run
 */
function inspectHostDigest(ref, run) {
  const result = run('docker', [
    'image',
    'inspect',
    '--format',
    '{{.Id}}',
    ref,
  ]);
  if (result.status !== 0) {
    throw new Error(`host image inspect failed for ${ref}`);
  }
  const digest = result.stdout.trim();
  if (!isValidSha256Digest(digest)) {
    throw new Error(`malformed host digest for ${ref}`);
  }
  return digest;
}

/**
 * @param {string} arch
 */
export function normalizeNodeArchitecture(arch) {
  if (arch === 'x86_64') {
    return 'amd64';
  }
  if (arch === 'aarch64') {
    return 'arm64';
  }
  return arch;
}

/**
 * @param {unknown} descriptor
 */
function isAttestationOrUnknownDescriptor(descriptor) {
  if (!descriptor || typeof descriptor !== 'object') {
    return true;
  }
  const entry = /** @type {{ mediaType?: unknown, artifactType?: unknown }} */ (
    descriptor
  );
  if (typeof entry.artifactType === 'string' && entry.artifactType.length > 0) {
    return true;
  }
  if (typeof entry.mediaType !== 'string') {
    return true;
  }
  return !MANIFEST_MEDIA_TYPES.has(entry.mediaType);
}

/**
 * @param {unknown} platform
 * @param {string} os
 * @param {string} architecture
 */
function platformMatches(platform, os, architecture) {
  if (!platform || typeof platform !== 'object') {
    return false;
  }
  const value = /** @type {{ os?: unknown, architecture?: unknown }} */ (
    platform
  );
  if (typeof value.os !== 'string' || typeof value.architecture !== 'string') {
    return false;
  }
  return (
    value.os === os &&
    normalizeNodeArchitecture(value.architecture) ===
      normalizeNodeArchitecture(architecture)
  );
}

/**
 * @param {unknown} parsed
 */
export function manifestConfigDigestFromObject(parsed) {
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('unreadable image manifest content');
  }
  const mediaType = /** @type {{ mediaType?: unknown }} */ (parsed).mediaType;
  if (typeof mediaType !== 'string' || !MANIFEST_MEDIA_TYPES.has(mediaType)) {
    throw new Error('refusing image manifest: unsupported media type');
  }
  const config = /** @type {{ config?: { digest?: unknown } }} */ (parsed)
    .config;
  const digest = config?.digest;
  if (typeof digest !== 'string' || !isValidSha256Digest(digest)) {
    throw new Error('malformed image config digest');
  }
  return digest;
}

/**
 * @param {string} stdout
 * @param {string} os
 * @param {string} architecture
 */
export function resolveManifestDigestFromIndex(stdout, os, architecture) {
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error('unreadable image index content');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('unreadable image index content');
  }
  const mediaType = /** @type {{ mediaType?: unknown }} */ (parsed).mediaType;
  if (typeof mediaType !== 'string' || !INDEX_MEDIA_TYPES.has(mediaType)) {
    throw new Error('refusing image index: unsupported media type');
  }
  const manifests = /** @type {{ manifests?: unknown }} */ (parsed).manifests;
  if (!Array.isArray(manifests)) {
    throw new Error('unreadable image index content');
  }
  /** @type {string[]} */
  const matches = [];
  for (const descriptor of manifests) {
    if (isAttestationOrUnknownDescriptor(descriptor)) {
      continue;
    }
    const entry = /** @type {{ digest?: unknown, platform?: unknown }} */ (
      descriptor
    );
    if (
      typeof entry.digest !== 'string' ||
      !isValidSha256Digest(entry.digest)
    ) {
      continue;
    }
    if (!platformMatches(entry.platform, os, architecture)) {
      continue;
    }
    matches.push(entry.digest);
  }
  if (matches.length === 0) {
    throw new Error('image index has no manifest for node platform');
  }
  if (matches.length > 1) {
    throw new Error('ambiguous image index manifests for node platform');
  }
  return matches[0];
}

/**
 * @param {string} node
 * @param {CommandRunner} run
 */
function inspectNodePlatform(node, run) {
  const osResult = run('docker', [
    'inspect',
    '--format',
    '{{.ImageManifestDescriptor.platform.os}}',
    node,
  ]);
  const archResult = run('docker', [
    'inspect',
    '--format',
    '{{.ImageManifestDescriptor.platform.architecture}}',
    node,
  ]);
  if (osResult.status !== 0 || archResult.status !== 0) {
    throw new Error(`node platform inspect failed for ${node}`);
  }
  const os = osResult.stdout.trim();
  const architecture = archResult.stdout.trim();
  if (!os || !architecture) {
    throw new Error(`node platform inspect failed for ${node}`);
  }
  return { os, architecture };
}

/**
 * @param {string} node
 * @param {string} digest
 * @param {CommandRunner} run
 */
function readCtrContent(node, digest, run) {
  const result = run('docker', [
    'exec',
    node,
    'ctr',
    '-n',
    'k8s.io',
    'content',
    'get',
    digest,
  ]);
  if (result.status !== 0) {
    throw new Error(`node image content unreadable for ${node}`);
  }
  const stdout = result.stdout.trim();
  if (!stdout) {
    throw new Error(`node image content unreadable for ${node}`);
  }
  return stdout;
}

/**
 * @param {string} node
 * @param {string} normalizedRef
 * @param {string} targetDigest
 * @param {CommandRunner} run
 * @returns {{ configId: string, manifestDigest: string, targetDigest: string }}
 */
function identityFromNodeTarget(node, targetDigest, run) {
  const targetContent = readCtrContent(node, targetDigest, run);
  /** @type {unknown} */
  let targetParsed;
  try {
    targetParsed = JSON.parse(targetContent);
  } catch {
    throw new Error('unreadable image target content');
  }
  if (!targetParsed || typeof targetParsed !== 'object') {
    throw new Error('unreadable image target content');
  }
  const mediaType = /** @type {{ mediaType?: unknown }} */ (targetParsed)
    .mediaType;
  if (typeof mediaType !== 'string') {
    throw new Error('refusing image target: missing media type');
  }

  let manifestDigest = targetDigest;

  if (INDEX_MEDIA_TYPES.has(mediaType)) {
    const { os, architecture } = inspectNodePlatform(node, run);
    manifestDigest = resolveManifestDigestFromIndex(
      targetContent,
      os,
      architecture,
    );
    const manifestContent = readCtrContent(node, manifestDigest, run);
    targetParsed = JSON.parse(manifestContent);
  } else if (!MANIFEST_MEDIA_TYPES.has(mediaType)) {
    throw new Error('refusing image target: unsupported media type');
  }

  const configId = manifestConfigDigestFromObject(targetParsed);
  return { configId, manifestDigest, targetDigest };
}

/**
 * @param {{
 *   node: string;
 *   ref: string;
 *   run?: CommandRunner;
 * }} opts
 * @returns {{ configId: string, manifestDigest: string, targetDigest: string } | null}
 */
export function readKindImageIdentity(opts) {
  const { node, ref, run = defaultRun } = opts;
  if (typeof node !== 'string' || node.length === 0) {
    throw new Error('refusing node image identity: malformed node');
  }
  if (typeof ref !== 'string' || ref.length === 0) {
    throw new Error('refusing node image identity: malformed ref');
  }
  const normalizedRef = normalizeCtrRef(ref);
  const listResult = run('docker', [
    'exec',
    node,
    'ctr',
    '-n',
    'k8s.io',
    'images',
    'ls',
  ]);
  if (listResult.status !== 0) {
    throw new Error(`node image inspect failed for ${node}`);
  }
  const targetDigest = parseCtrDigest(listResult.stdout, normalizedRef);
  if (targetDigest === null) {
    return null;
  }
  return identityFromNodeTarget(node, targetDigest, run);
}

export function parseCtrDigest(stdout, normalizedRef) {
  /** @type {string[]} */
  const matches = [];
  for (const line of stdout.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(/\s+/);
    if (parts[0] === normalizedRef && parts[2]) {
      matches.push(parts[2]);
    }
  }
  if (matches.length > 1) {
    throw new Error(`ambiguous duplicate rows for ${normalizedRef}`);
  }
  if (matches.length === 0) {
    return null;
  }
  const digest = matches[0];
  if (!isValidSha256Digest(digest)) {
    throw new Error(`malformed node digest for ${normalizedRef}`);
  }
  return digest;
}

/**
 * @param {string} node
 * @param {string} result
 */
function logKindLoad(node, result) {
  console.error(`phase=kind-load node=${node} result=${result}`);
  // FD3 is opened by the interactive dev image loader; no raw subprocess data.
  if (process.env.OFFSCREEN_DEV_PROGRESS !== 'quiet' && /^offscreen-dev-(control-plane|worker)$/.test(node)) {
    try { if (isatty(3)) writeSync(3, '[dev] images / ' + node + ': ' + result + '\n'); } catch { /* no terminal */ }
  }
}

/**
 * @param {string[]} names
 * @param {string} clusterName
 */
export function sortKindNodes(names, clusterName) {
  return [...names].sort((a, b) => {
    const aSuffix = a.slice(clusterName.length + 1);
    const bSuffix = b.slice(clusterName.length + 1);
    const aPri = aSuffix === 'control-plane' ? 0 : 1;
    const bPri = bSuffix === 'control-plane' ? 0 : 1;
    if (aPri !== bPri) return aPri - bPri;
    return a.localeCompare(b);
  });
}

/**
 * @param {ReturnType<typeof readKindProfile>} profile
 * @param {CommandRunner} run
 */
export function discoverKindNodes(profile, run) {
  const result = run('kind', ['get', 'nodes', '--name', profile.clusterName]);
  if (result.status !== 0) {
    throw new Error(`kind get nodes failed for ${profile.clusterName}`);
  }
  const names = result.stdout
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => line.replace(/^node\//, ''));
  if (names.length === 0) {
    throw new Error('kind node inventory is empty');
  }
  if (names.length !== profile.nodeCount) {
    throw new Error(
      `kind node count ${names.length} does not match profile ${profile.nodeCount}`,
    );
  }
  const unique = new Set(names);
  if (unique.size !== names.length) {
    throw new Error('duplicate kind node names in inventory');
  }

  const expected = profile.roles.map(
    (role) => `${profile.clusterName}-${role}`,
  );
  const expectedSet = new Set(expected);
  for (const expectedName of expected) {
    if (!unique.has(expectedName)) {
      throw new Error(`missing expected kind node ${expectedName}`);
    }
  }
  for (const name of names) {
    if (!expectedSet.has(name)) {
      throw new Error(`foreign kind node ${name}`);
    }
    if (!name.startsWith(`${profile.clusterName}-`)) {
      throw new Error(
        `kind node ${name} does not belong to ${profile.clusterName}`,
      );
    }
    const label = run('docker', [
      'inspect',
      '--format',
      '{{index .Config.Labels "io.x-k8s.kind.cluster"}}',
      name,
    ]);
    if (label.status !== 0) {
      throw new Error(`docker inspect failed for node ${name}`);
    }
    if (label.stdout.trim() !== profile.clusterName) {
      throw new Error(`kind node ${name} has foreign cluster label`);
    }
  }

  return sortKindNodes(names, profile.clusterName);
}

/**
 * @param {string} clusterName
 * @param {string} ref
 * @param {string} node
 * @param {CommandRunner} run
 */
function loadImageToNode(clusterName, ref, node, run) {
  const result = run('kind', [
    'load',
    'docker-image',
    ref,
    '--name',
    clusterName,
    '--nodes',
    node,
  ]);
  if (result.status !== 0) {
    throw new Error(`kind load failed for ${node}`);
  }
}

/**
 * @param {{
 *   profileId: 'dev' | 'release';
 *   ref: string;
 *   expectedDigest?: string;
 *   run?: CommandRunner;
 * }} opts
 */
export function ensureKindImage(opts) {
  const { profileId, ref, expectedDigest, run = defaultRun } = opts;
  assertProfileId(profileId);
  const validatedRef = validateRefForProfile(profileId, ref);
  const profile = readKindProfile(profileId);

  let hostDigest = inspectHostDigest(validatedRef, run);
  if (expectedDigest !== undefined && expectedDigest !== '') {
    if (!isValidSha256Digest(expectedDigest)) {
      throw new Error('malformed expected digest');
    }
    if (hostDigest !== expectedDigest) {
      throw new Error('expected digest does not match host image');
    }
  }

  const nodes = discoverKindNodes(profile, run);
  const strictAgent =
    profileId === 'dev' &&
    (DEV_AGENT_RE.test(validatedRef) || DEV_API_FOUNDATION_RE.test(validatedRef));

  /** @type {Map<string, { configId: string, manifestDigest: string, targetDigest: string } | null>} */
  const snapshot = new Map();
  for (const node of nodes) {
    snapshot.set(node, readKindImageIdentity({ node, ref: validatedRef, run }));
  }

  if (strictAgent) {
    // Strict all-node gate before any export/import/tag: every node mapping is
    // either truly absent or has targetDigest === the admitted host digest.
    // Unreadable, malformed, duplicate or missing-node inventory already threw
    // above. A matching configId with a different target is a conflict.
    for (const node of nodes) {
      const identity = snapshot.get(node);
      if (identity !== null && identity?.targetDigest !== hostDigest) {
        throw new Error(`agent-node-target-conflict node=${node}`);
      }
    }
  }

  /** @type {string[]} */
  const loadedNodes = [];
  /** @type {string[]} */
  const reusedNodes = [];

  const missing = nodes.filter(node => snapshot.get(node)?.targetDigest !== hostDigest);
  for (const node of nodes) {
    if (!missing.includes(node)) {
      logKindLoad(node, 'reused');
      reusedNodes.push(node);
    }
  }

  // Kind exports a Docker archive once per invocation. When both dev nodes
  // need the same immutable generation, export once ourselves and import
  // sequentially: no concurrent containerd transfers over WSL.
  let archiveDir = null;
  try {
    if (profileId === 'dev' && missing.length > 1) {
      archiveDir = mkdtempSync(join(tmpdir(), 'offscreen-kind-image-'));
      const archive = join(archiveDir, 'image.tar');
      if (inspectHostDigest(validatedRef, run) !== hostDigest) {
        throw new Error('host image digest changed before export');
      }
      const exported = run('docker', ['image', 'save', '--output', archive, validatedRef], { timeout: 300_000 });
      if (exported.status !== 0) throw new Error('dev image archive export failed');
    }
    for (const node of missing) {
      logKindLoad(node, 'miss');
      if (inspectHostDigest(validatedRef, run) !== hostDigest) {
        throw new Error('host image digest changed before load');
      }
      if (strictAgent) {
        // Never import over an existing mapping; exact target reuse only.
        const current = readKindImageIdentity({ node, ref: validatedRef, run });
        if (current !== null) {
          if (current.targetDigest !== hostDigest) {
            throw new Error(`agent-node-target-conflict node=${node}`);
          }
          logKindLoad(node, 'reused');
          reusedNodes.push(node);
          continue;
        }
      }
      if (archiveDir) {
        const imported = run('kind', ['load', 'image-archive', join(archiveDir, 'image.tar'), '--name', profile.clusterName, '--nodes', node], { timeout: 300_000 });
        if (imported.status !== 0) throw new Error('kind archive load failed for ' + node);
      } else {
        loadImageToNode(profile.clusterName, validatedRef, node, run);
      }
      loadedNodes.push(node);
      logKindLoad(node, 'loaded');
      const afterLoad = readKindImageIdentity({ node, ref: validatedRef, run });
      if (!afterLoad || afterLoad.targetDigest !== hostDigest) {
        throw new Error(`post-load-mismatch node=${node}`);
      }
    }
  } finally {
    if (archiveDir) rmSync(archiveDir, { recursive: true, force: true });
  }

  const receiptHost = inspectHostDigest(validatedRef, run);
  if (receiptHost !== hostDigest) {
    throw new Error('host image digest changed before receipt');
  }
  hostDigest = receiptHost;

  /** @type {Record<string, { configId: string, manifestDigest: string, targetDigest: string }>} */
  const receiptNodes = {};
  for (const node of nodes) {
    const identity = readKindImageIdentity({ node, ref: validatedRef, run });
    if (!identity || identity.targetDigest !== hostDigest) {
      throw new Error(`final-verify-mismatch node=${node}`);
    }
    receiptNodes[node] = identity;
  }

  return {
    ref: validatedRef,
    digest: hostDigest,
    loadedNodes,
    reusedNodes,
    nodes: receiptNodes,
  };
}

/**
 * @param {string} command
 * @param {string[]} args
 * @param {{ timeout?: number, maxBuffer?: number }} [options]
 */
export function defaultRun(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    timeout: options.timeout ?? DEFAULT_TIMEOUT_MS,
    ...(options.maxBuffer === undefined ? {} : { maxBuffer: options.maxBuffer }),
  });
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    signal: result.signal,
  };
}

/**
 * @param {string} profileId
 * @param {string} ref
 * @param {string} node
 * @param {CommandRunner} run
 */
export function inspectKindImageOnNode(profileId, ref, node, run = defaultRun) {
  assertProfileId(profileId);
  const validatedRef = validateRefForProfile(profileId, ref);
  const profile = readKindProfile(profileId);
  const nodes = discoverKindNodes(profile, run);
  if (!nodes.includes(node)) {
    throw new Error(`refusing node image identity: foreign kind node ${node}`);
  }
  return readKindImageIdentity({ node, ref: validatedRef, run });
}

const AGENT_REF_PREFIX = 'offscreen-dev-workspace:agent-';
const AGENT_WORKFLOWS_PATH = 'workloads/storyteller/workflow.js';
const AGENT_EVIDENCE_MAX_BYTES = 262_144;
const AGENT_RECEIPT_KEYS = [
  'bundleBytes',
  'bundleSha256',
  'format',
  'pins',
  'pluginSnapshot',
  'resolved',
  'workflowsPath',
];

// Fixed in-image script: imports the compiled helpers (never builds a bundle),
// recomputes the receipt from the actual installed composition and bundle
// bytes, and emits only the computed and stored receipts plus byte facts.
const AGENT_EVIDENCE_SCRIPT = [
  "import{readFileSync as r}from'node:fs';",
  "import{createHash as h}from'node:crypto';",
  "const d='/app/apps/agent-worker/dist';",
  "const f='/app/apps/agent-worker/dist/build-bundle.js';",
  'const m=await import(f);',
  'const c=m.resolveComposition(f);',
  'm.assertComposition(c);',
  "const s=m.assertLockfileComposition(r('/app/pnpm-lock.yaml','utf8'));",
  "const b=r(d+'/workflow-bundle.js');",
  "const t=b.toString('utf8');",
  "if(!Buffer.from(t,'utf8').equals(b))throw new Error('bundle-roundtrip');",
  "const k=m.buildReceipt(c,s,t,'workloads/storyteller/workflow.js');",
  "const o=JSON.parse(r(d+'/bundle-receipt.json','utf8'));",
  "process.stdout.write(JSON.stringify({sha:h('sha256').update(b).digest('hex'),bytes:b.length,computed:k,stored:o}));",
].join('');

/**
 * Exact structural equality for JSON values: same key sets, no extras.
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean}
 */
function jsonEqual(a, b) {
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return a === b;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  if (ka.length !== kb.length || ka.some((key, i) => key !== kb[i])) return false;
  return ka.every((key) => jsonEqual(/** @type {any} */ (a)[key], /** @type {any} */ (b)[key]));
}

/**
 * Require the exact agent ref's fingerprint label and Docker image ID to equal
 * the expected values.
 * @param {string} ref
 * @param {string} fingerprint
 * @param {string} expectedDigest
 * @param {CommandRunner} run
 */
function assertAgentHostIdentity(ref, fingerprint, expectedDigest, run) {
  const label = run('docker', [
    'image', 'inspect', '--format', '{{index .Config.Labels "offscreen.fingerprint"}}', ref,
  ]);
  if (label.status !== 0 || label.stdout.trim() !== fingerprint) {
    throw new Error('refusing agent artifact: fingerprint label mismatch');
  }
  if (inspectHostDigest(ref, run) !== expectedDigest) {
    throw new Error('expected digest does not match host image');
  }
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, string>}
 */
function isStringRecord(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.values(value).every((entry) => typeof entry === 'string')
  );
}

/**
 * Recompute the workflow bundle receipt inside the immutable admitted image
 * (run by Docker image ID, never by the mutable tag) through a short,
 * network-less, read-only container: no mounts, credentials, daemon or provider.
 * @param {{ ref: string, expectedDigest: string, run?: CommandRunner }} opts
 * @returns {{ bundleSha256: string, bundleBytes: number, pins: Record<string, string>, pluginSnapshot: string }}
 */
export function readAgentBundleEvidence(opts) {
  throw new Error('synthetic agent artifact admission retired');
  const { ref, expectedDigest, run = defaultRun } = opts;
  if (typeof ref !== 'string' || !DEV_AGENT_RE.test(ref)) {
    throw new Error('refusing agent bundle read: not an exact agent ref');
  }
  const fingerprint = ref.slice(AGENT_REF_PREFIX.length);
  if (!isValidSha256Digest(expectedDigest ?? '')) {
    throw new Error('malformed expected digest');
  }
  assertAgentHostIdentity(ref, fingerprint, expectedDigest, run);
  const result = run(
    'docker',
    [
      'run', '--rm', '--pull', 'never', '--network', 'none', '--read-only',
      '--entrypoint', 'node', expectedDigest,
      '--input-type=module', '-e', AGENT_EVIDENCE_SCRIPT,
    ],
    { timeout: 60_000, maxBuffer: AGENT_EVIDENCE_MAX_BYTES },
  );
  if (result.status !== 0 || result.signal) {
    throw new Error('agent bundle receipt unreadable from image');
  }
  if (
    typeof result.stdout !== 'string' ||
    Buffer.byteLength(result.stdout) > AGENT_EVIDENCE_MAX_BYTES
  ) {
    throw new Error('agent bundle receipt malformed');
  }
  /** @type {any} */
  let evidence;
  try {
    evidence = JSON.parse(result.stdout);
  } catch {
    throw new Error('agent bundle receipt malformed');
  }
  const computed = evidence?.computed;
  const stored = evidence?.stored;
  if (
    !evidence ||
    typeof evidence !== 'object' ||
    Object.keys(evidence).sort().join() !== 'bytes,computed,sha,stored' ||
    !computed ||
    typeof computed !== 'object' ||
    !stored ||
    typeof stored !== 'object'
  ) {
    throw new Error('agent bundle receipt malformed');
  }
  if (typeof evidence.sha !== 'string' || !/^[0-9a-f]{64}$/.test(evidence.sha)) {
    throw new Error('agent bundle hash malformed');
  }
  if (!Number.isSafeInteger(evidence.bytes) || evidence.bytes < 0) {
    throw new Error('agent bundle length malformed');
  }
  if (
    Object.keys(computed).sort().join() !== AGENT_RECEIPT_KEYS.join() ||
    Object.keys(stored).sort().join() !== AGENT_RECEIPT_KEYS.join()
  ) {
    throw new Error('agent bundle receipt fields mismatch');
  }
  if (
    computed.format !== 1 ||
    computed.workflowsPath !== AGENT_WORKFLOWS_PATH ||
    typeof computed.pluginSnapshot !== 'string' ||
    computed.pluginSnapshot.length === 0 ||
    !isStringRecord(computed.pins) ||
    !isStringRecord(computed.resolved) ||
    Object.keys(computed.pins).length === 0
  ) {
    throw new Error('agent bundle receipt malformed');
  }
  if (computed.bundleSha256 !== evidence.sha || stored.bundleSha256 !== evidence.sha) {
    throw new Error('agent bundle receipt hash mismatch');
  }
  if (computed.bundleBytes !== evidence.bytes || stored.bundleBytes !== evidence.bytes) {
    throw new Error('agent bundle receipt length mismatch');
  }
  if (!jsonEqual(computed, stored)) {
    throw new Error('agent bundle receipt fields mismatch');
  }
  assertAgentHostIdentity(ref, fingerprint, expectedDigest, run);
  return {
    bundleSha256: evidence.sha,
    bundleBytes: evidence.bytes,
    pins: { ...computed.pins },
    pluginSnapshot: computed.pluginSnapshot,
  };
}

/**
 * Verify the admitted agent image and distribute it to every dev node with the
 * strict all-node gate. Success is one object, no partial success.
 * @param {{ ref: string, fingerprint: string, expectedDigest: string, run?: CommandRunner }} opts
 */
export function ensureAgentArtifact(opts) {
  throw new Error('synthetic agent artifact admission retired');
  const { ref, fingerprint, expectedDigest, run = defaultRun } = opts;
  validateRefForProfile('dev', ref);
  if (!DEV_AGENT_RE.test(ref) || ref !== `${AGENT_REF_PREFIX}${fingerprint}`) {
    throw new Error('refusing agent artifact: ref does not match fingerprint');
  }
  if (!isValidSha256Digest(expectedDigest ?? '')) {
    throw new Error('malformed expected digest');
  }
  assertAgentHostIdentity(ref, fingerprint, expectedDigest, run);
  const { bundleSha256 } = readAgentBundleEvidence({ ref, expectedDigest, run });
  const receipt = ensureKindImage({ profileId: 'dev', ref, expectedDigest, run });
  return {
    ref,
    fingerprint,
    digest: receipt.digest,
    bundleSha256,
    nodes: receipt.nodes,
  };
}

/**
 * Verify the admitted API foundation image (exact ref, fingerprint label,
 * immutable Docker image ID) and distribute it to every dev node with the
 * strict all-node gate: actual required-node target mapping is preflighted
 * before any export/import, conflicts or unreadable inventory refuse, and the
 * final receipt is actual per-node evidence plus a host recheck. No bundle
 * evidence and no alias tag exist for this role.
 * @param {{ ref: string, fingerprint: string, expectedDigest: string, run?: CommandRunner }} opts
 */
export function ensureApiFoundationArtifact(opts) {
  const { ref, fingerprint, expectedDigest, run = defaultRun } = opts;
  validateRefForProfile('dev', ref);
  if (
    !DEV_API_FOUNDATION_RE.test(ref) ||
    ref !== `${API_FOUNDATION_REF_PREFIX}${fingerprint}`
  ) {
    throw new Error('refusing api foundation artifact: ref does not match fingerprint');
  }
  if (!isValidSha256Digest(expectedDigest ?? '')) {
    throw new Error('malformed expected digest');
  }
  assertAgentHostIdentity(ref, fingerprint, expectedDigest, run);
  const receipt = ensureKindImage({ profileId: 'dev', ref, expectedDigest, run });
  assertAgentHostIdentity(ref, fingerprint, expectedDigest, run);
  return { ref, fingerprint, digest: receipt.digest, nodes: receipt.nodes };
}

/**
 * Fresh read-only proof that the admitted agent image is still exactly the
 * stored binding on the host and on every dev node. No import, tag or repair.
 * @param {{ ref: string, fingerprint: string, digest: string, nodes: Record<string, { configId: string, manifestDigest: string, targetDigest: string }> }} binding
 * @param {{ run?: CommandRunner }} [options]
 */
export function verifyAdmittedAgentImage(binding, { run = defaultRun } = {}) {
  if (!binding || typeof binding !== 'object') {
    throw new Error('refusing agent verification: malformed binding');
  }
  const { ref, fingerprint, digest, nodes: stored } = binding;
  validateRefForProfile('dev', ref);
  if (
    !DEV_AGENT_RE.test(ref) ||
    typeof fingerprint !== 'string' ||
    ref !== `${AGENT_REF_PREFIX}${fingerprint}`
  ) {
    throw new Error('refusing agent verification: ref does not match fingerprint');
  }
  if (!isValidSha256Digest(digest ?? '')) {
    throw new Error('refusing agent verification: malformed digest');
  }
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
    throw new Error('refusing agent verification: malformed node map');
  }
  assertAgentHostIdentity(ref, fingerprint, digest, run);
  const profile = readKindProfile('dev');
  const discovered = discoverKindNodes(profile, run);
  const storedNames = Object.keys(stored).sort();
  const discoveredNames = [...discovered].sort();
  if (
    storedNames.length !== discoveredNames.length ||
    storedNames.some((name, i) => name !== discoveredNames[i])
  ) {
    throw new Error('agent verification node set mismatch');
  }
  /** @type {Record<string, { configId: string, manifestDigest: string, targetDigest: string }>} */
  const nodes = {};
  for (const node of discovered) {
    const expected = stored[node];
    if (
      !expected ||
      !isValidSha256Digest(expected.targetDigest ?? '') ||
      !isValidSha256Digest(expected.manifestDigest ?? '') ||
      !isValidSha256Digest(expected.configId ?? '')
    ) {
      throw new Error(`agent verification malformed stored node ${node}`);
    }
    const actual = readKindImageIdentity({ node, ref, run });
    if (
      !actual ||
      actual.targetDigest !== expected.targetDigest ||
      actual.manifestDigest !== expected.manifestDigest ||
      actual.configId !== expected.configId ||
      actual.targetDigest !== digest
    ) {
      throw new Error(`agent verification node mismatch node=${node}`);
    }
    nodes[node] = {
      configId: actual.configId,
      manifestDigest: actual.manifestDigest,
      targetDigest: actual.targetDigest,
    };
  }
  assertAgentHostIdentity(ref, fingerprint, digest, run);
  return { ref, fingerprint, digest, nodes };
}

/**
 * Fresh read-only proof that the admitted API foundation image is still exactly the
 * stored binding on the host and on every dev node. No import, tag or repair.
 * @param {{ ref: string, fingerprint: string, digest: string, nodes: Record<string, { configId: string, manifestDigest: string, targetDigest: string }> }} binding
 * @param {{ run?: CommandRunner }} [options]
 */
export function verifyAdmittedApiImage(binding, { run = defaultRun } = {}) {
  if (!binding || typeof binding !== 'object') {
    throw new Error('refusing api foundation verification: malformed binding');
  }
  const { ref, fingerprint, digest, nodes: stored } = binding;
  validateRefForProfile('dev', ref);
  if (
    !DEV_API_FOUNDATION_RE.test(ref) ||
    typeof fingerprint !== 'string' ||
    ref !== `${API_FOUNDATION_REF_PREFIX}${fingerprint}`
  ) {
    throw new Error('refusing api foundation verification: ref does not match fingerprint');
  }
  if (!isValidSha256Digest(digest ?? '')) {
    throw new Error('refusing api foundation verification: malformed digest');
  }
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
    throw new Error('refusing api foundation verification: malformed node map');
  }
  assertAgentHostIdentity(ref, fingerprint, digest, run);
  const profile = readKindProfile('dev');
  const discovered = discoverKindNodes(profile, run);
  const storedNames = Object.keys(stored).sort();
  const discoveredNames = [...discovered].sort();
  if (
    storedNames.length !== discoveredNames.length ||
    storedNames.some((name, i) => name !== discoveredNames[i])
  ) {
    throw new Error('api foundation verification node set mismatch');
  }
  /** @type {Record<string, { configId: string, manifestDigest: string, targetDigest: string }>} */
  const nodes = {};
  for (const node of discovered) {
    const expected = stored[node];
    if (
      !expected ||
      !isValidSha256Digest(expected.targetDigest ?? '') ||
      !isValidSha256Digest(expected.manifestDigest ?? '') ||
      !isValidSha256Digest(expected.configId ?? '')
    ) {
      throw new Error(`api foundation verification malformed stored node ${node}`);
    }
    const actual = readKindImageIdentity({ node, ref, run });
    if (
      !actual ||
      actual.targetDigest !== expected.targetDigest ||
      actual.manifestDigest !== expected.manifestDigest ||
      actual.configId !== expected.configId ||
      actual.targetDigest !== digest
    ) {
      throw new Error(`api foundation verification node mismatch node=${node}`);
    }
    nodes[node] = {
      configId: actual.configId,
      manifestDigest: actual.manifestDigest,
      targetDigest: actual.targetDigest,
    };
  }
  assertAgentHostIdentity(ref, fingerprint, digest, run);
  return { ref, fingerprint, digest, nodes };
}

function isCli() {
  return Boolean(process.argv[1]?.endsWith('kind-image-loader.mjs'));
}

if (isCli()) {
  const command = process.argv[2];
  if (command === 'release-generation') {
    try {
      process.stdout.write(JSON.stringify(ensureReleaseGenerationImage({ ref: process.argv[3] })) + '\n');
    } catch (error) {
      console.error(error.message);
      process.exit(1);
    }
  } else if (command === 'agent-artifact') {
    try {
      const [, , , ref, fingerprint, expectedDigest] = process.argv;
      process.stdout.write(
        `${JSON.stringify(ensureAgentArtifact({ ref, fingerprint, expectedDigest }))}\n`,
      );
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    }
  } else if (command === 'api-foundation-artifact') {
    try {
      if (process.argv.length !== 6) {
        throw new Error('usage: api-foundation-artifact <ref> <fingerprint> <dockerImageId>');
      }
      const [, , , ref, fingerprint, expectedDigest] = process.argv;
      process.stdout.write(
        `${JSON.stringify(ensureApiFoundationArtifact({ ref, fingerprint, expectedDigest }))}\n`,
      );
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    }
  } else if (command === 'inspect') {
    const profileId = process.argv[3];
    const ref = process.argv[4];
    const node = process.argv[5];
    try {
      const identity = inspectKindImageOnNode(profileId, ref, node);
      process.stdout.write(`${JSON.stringify(identity)}\n`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(message);
      process.exit(1);
    }
  } else {
    const profileId = command;
    const ref = process.argv[3];
    const expectedDigest = process.argv[4];
    try {
      const receipt = ensureKindImage({
        profileId,
        ref,
        expectedDigest,
      });
      process.stdout.write(`${JSON.stringify(receipt)}\n`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(message);
      process.exit(1);
    }
  }
}

/**
 * Resolve a runtime image root to its platform configuration digest through the
 * node's content-addressed store. Every descriptor is hash-verified against the
 * digest it was fetched by; traversal is bounded (depth, size, cycles) and accepts
 * only single-child import wrappers or a unique node-platform manifest. Any
 * unverified, malformed, ambiguous or missing content throws. With `stopAtDigest`
 * the walk returns `{ exact: true }` on reaching that digest. Node membership is
 * the caller's responsibility (see resolveRuntimePlatformConfig).
 * @returns {{ exact: true } | { config: string }}
 */
function resolveRuntimeImageGraph({ node, rootDigest, stopAtDigest = null, run }) {
  let digest = rootDigest;
  const visited = new Set();
  for (let depth = 0; depth < 8; depth++) {
    if (stopAtDigest !== null && digest === stopAtDigest) return { exact: true };
    if (visited.has(digest)) throw new Error('cyclic image graph');
    visited.add(digest);
    const result = run('docker', ['exec', node, 'ctr', '-n', 'k8s.io', 'content', 'get', digest]);
    if (result.status !== 0 || typeof result.stdout !== 'string' || result.stdout.length > 1024 * 1024 ||
        'sha256:' + createHash('sha256').update(result.stdout).digest('hex') !== digest) throw new Error('unverified image content');
    const body = JSON.parse(result.stdout);
    if (body.schemaVersion !== 2 || body.artifactType) throw new Error('invalid image descriptor');
    if (MANIFEST_MEDIA_TYPES.has(body.mediaType)) {
      return { config: manifestConfigDigestFromObject(body) };
    }
    if (!INDEX_MEDIA_TYPES.has(body.mediaType) || !Array.isArray(body.manifests)) throw new Error('invalid image index');
    const child = body.manifests[0];
    if (body.manifests.length === 1 && !child?.platform &&
        !child?.artifactType && (INDEX_MEDIA_TYPES.has(child?.mediaType) || MANIFEST_MEDIA_TYPES.has(child?.mediaType))) {
      if (!isValidSha256Digest(child.digest)) throw new Error('invalid wrapper digest');
      digest = child.digest;
    } else {
      const platform = inspectNodePlatform(node, run);
      digest = resolveManifestDigestFromIndex(result.stdout, platform.os, platform.architecture);
    }
  }
  throw new Error('image graph depth exceeded');
}

/** True only for a node of the profile's cluster that the loader currently discovers. Throws on discovery failure. */
function isProfileNode(profile, node, run) {
  if (!profile.roles.some(role => node === profile.clusterName + '-' + role)) return false;
  return discoverKindNodes(profile, run).includes(node);
}

/**
 * Read-only: the hash-verified platform configuration digest that `digest`
 * resolves to on a named node of the profile. Returns null for a foreign or
 * undiscoverable node, a malformed digest, or any unverifiable/ambiguous graph.
 * @returns {string | null}
 */
export function resolveRuntimePlatformConfig({ profileId, node, digest, run = defaultRun }) {
  if (!isValidSha256Digest(digest)) return null;
  try {
    const profile = readKindProfile(profileId);
    if (!isProfileNode(profile, node, run)) return null;
    const resolved = resolveRuntimeImageGraph({ node, rootDigest: digest, run });
    return isValidSha256Digest(resolved.config) ? resolved.config : null;
  } catch {
    return null;
  }
}

/**
 * A containerd import may report a synthetic OCI index wrapping the loaded
 * target. Accept only a content-hash-verified, single-child index chain ending
 * at the expected target, or prove identical platform configuration through
 * both hash-verified descriptor graphs. Never accept by alias membership.
 */
export function matchesRuntimeImageDigest({ profileId, node, observedDigest, expectedDigest, acceptedIds, run = defaultRun }) {
  if (!isValidSha256Digest(observedDigest) || !isValidSha256Digest(expectedDigest)) return false;
  if (acceptedIds.includes(observedDigest)) return true;
  const profile = readKindProfile(profileId);
  if (!profile.roles.some(role => node === profile.clusterName + '-' + role)) return false;
  try {
    if (!isProfileNode(profile, node, run)) return false;
    // An import wrapper can point to an older packaging index whose platform
    // manifest still commits to the very same executable configuration.
    // Resolve both graphs from the scheduled node's content-addressed store.
    const observed = resolveRuntimeImageGraph({ node, rootDigest: observedDigest, stopAtDigest: expectedDigest, run });
    if (observed.exact) return true;
    const expected = resolveRuntimeImageGraph({ node, rootDigest: expectedDigest, run });
    return isValidSha256Digest(observed.config) && observed.config === expected.config;
  } catch {
    return false;
  }
}

/** Full digest tags are immutable by contract; never overwrite a conflicting tag. */
export function releaseGenerationRef(ref, digest) {
  validateRefForProfile('release', ref);
  if (!isValidSha256Digest(digest)) throw new Error('invalid release generation digest');
  return ref.split(':')[0] + ':sha256-' + digest.slice(7);
}

export function ensureReleaseGenerationImage({ ref, run = defaultRun }) {
  validateRefForProfile('release', ref);
  const digest = inspectHostDigest(ref, run);
  const generationRef = releaseGenerationRef(ref, digest);
  const nodes = discoverKindNodes(readKindProfile('release'), run);
  // Refuse any existing node mapping that contradicts the content-addressed name.
  for (const node of nodes) {
    const existing = readKindImageIdentity({ node, ref: generationRef, run });
    if (existing && existing.targetDigest !== digest) throw new Error('immutable release node tag conflict: ' + node);
  }
  const listed = run('docker', ['image', 'ls', '--filter', 'reference=' + generationRef, '--format', '{{.Repository}}:{{.Tag}}']);
  if (listed.status !== 0) throw new Error('release generation host inventory unreadable');
  const names = listed.stdout.trim().split('\n').filter(Boolean);
  if (names.some(name => name !== generationRef) || names.length > 1) throw new Error('ambiguous release generation host inventory');
  if (names.length === 0) {
    // Tag by immutable ID, not the mutable build alias.
    const tagged = run('docker', ['image', 'tag', digest, generationRef]);
    if (tagged.status !== 0) throw new Error('release generation host tag failed');
  }
  if (inspectHostDigest(generationRef, run) !== digest) throw new Error('immutable release host tag conflict');
  const receipt = ensureKindImage({ profileId: 'release', ref: generationRef, expectedDigest: digest, run });
  if (inspectHostDigest(ref, run) !== digest) throw new Error('release build alias changed during generation load');
  return { ...receipt, ref, runtimeRef: generationRef };
}
