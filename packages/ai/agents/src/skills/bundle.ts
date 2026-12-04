// Node-side skill bundle preparation (SKL §4 resource profile, §5 digest). Never imported from src/turn/**.
// Bytes in, immutable prepared artifact out. No path, no filesystem, no model-supplied OS input.
import { createHash } from 'node:crypto';
import { parseSkillMarkdown, SKILL_NAME_PATTERN, type SkillFrontmatter, type SkillParseCode } from './parse.js';

export const SKILL_BUNDLE_LIMITS = Object.freeze({
  eligibleBundles: 8,
  files: 32,
  bundleBytes: 256 * 1024,
  resourceBytes: 32 * 1024,
  pathBytes: 256,
  pathSegments: 4,
});

const DIGEST_ALGORITHM = 'agent-skills-bundle-v1';
const SEGMENT = /^[a-z0-9][a-z0-9._-]*$/;
const RESERVED_DEVICE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/;
const ALLOWED_EXTENSION = /\.(?:md|txt|json)$/;
const RESOURCE_ROOTS: ReadonlySet<string> = new Set(['references', 'assets']);

export interface SkillFile {
  readonly path: string;
  readonly bytes: Uint8Array;
}
export interface SkillRef {
  readonly name: string;
  readonly digest: string;
}
export interface SkillSummary {
  readonly name: string;
  readonly description: string;
}

export interface PreparedSkillBundle {
  readonly ref: SkillRef;
  readonly summary: SkillSummary;
  readonly frontmatter: SkillFrontmatter;
  /** Exact decoded SKILL.md Markdown body. */
  readonly instructions: string;
  /** Inert text of an included references/assets file; undefined for anything else (including SKILL.md). */
  resource(path: string): string | undefined;
}

export type SkillBundleRefusal =
  | SkillParseCode
  | 'invalid-name'
  | 'too-many-files'
  | 'bundle-too-large'
  | 'file-too-large'
  | 'invalid-path'
  | 'duplicate-path'
  | 'path-conflict'
  | 'unsupported-extension'
  | 'missing-skill-md'
  | 'invalid-resource-text';

export type PrepareSkillBundleResult =
  | { ok: true; bundle: PreparedSkillBundle }
  | { ok: false; code: SkillBundleRefusal; path?: string };

function validPath(path: string): boolean {
  if (path.length === 0 || path.length > SKILL_BUNDLE_LIMITS.pathBytes || !/^[\x21-\x7e]+$/.test(path)) return false;
  const segments = path.split('/');
  if (segments.length > SKILL_BUNDLE_LIMITS.pathSegments) return false;
  if (path === 'SKILL.md') return true;
  if (segments.length < 2 || !RESOURCE_ROOTS.has(segments[0] as string)) return false;
  return segments.every((segment) => SEGMENT.test(segment) && !segment.endsWith('.') && !RESERVED_DEVICE.test(segment.split('.')[0] as string));
}

/** Pure digest over exact bytes: sorted ASCII-ordinal paths, each with byte count and SHA-256. */
function computeDigest(directoryName: string, files: readonly SkillFile[]): string {
  const entries = [...files]
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map((file) => [file.path, file.bytes.byteLength, createHash('sha256').update(file.bytes).digest('hex')]);
  return createHash('sha256').update(JSON.stringify([DIGEST_ALGORITHM, directoryName, entries]), 'utf8').digest('hex');
}

export function prepareSkillBundle(directoryName: string, files: readonly SkillFile[]): PrepareSkillBundleResult {
  const refuse = (code: SkillBundleRefusal, path?: string): PrepareSkillBundleResult =>
    path === undefined ? { ok: false, code } : { ok: false, code, path };
  if (!SKILL_NAME_PATTERN.test(directoryName) || directoryName.length > 64) return refuse('invalid-name');

  // 1. Count, size and path checks come from lengths only, before any byte is copied or decoded.
  if (files.length > SKILL_BUNDLE_LIMITS.files) return refuse('too-many-files');
  let total = 0;
  const seen = new Set<string>();
  for (const file of files) {
    if (typeof file.path !== 'string' || !(file.bytes instanceof Uint8Array)) return refuse('invalid-path');
    if (!validPath(file.path)) return refuse('invalid-path');
    if (file.path !== 'SKILL.md' && !ALLOWED_EXTENSION.test(file.path)) return refuse('unsupported-extension', file.path);
    if (seen.has(file.path)) return refuse('duplicate-path', file.path);
    seen.add(file.path);
    const limit = file.path === 'SKILL.md' ? 64 * 1024 : SKILL_BUNDLE_LIMITS.resourceBytes;
    if (file.bytes.byteLength > limit) return refuse('file-too-large', file.path);
    total += file.bytes.byteLength;
    if (total > SKILL_BUNDLE_LIMITS.bundleBytes) return refuse('bundle-too-large');
  }
  if (!seen.has('SKILL.md')) return refuse('missing-skill-md');
  // A path used as a file may not also be a directory of another path.
  for (const path of seen) {
    const segments = path.split('/');
    for (let i = 1; i < segments.length; i += 1) {
      if (seen.has(segments.slice(0, i).join('/'))) return refuse('path-conflict', path);
    }
  }

  // 2. Own private copy: later mutation of the caller's buffers cannot change this artifact.
  const owned: SkillFile[] = files.map((file) => ({ path: file.path, bytes: Uint8Array.from(file.bytes) }));
  const skill = owned.find((file) => file.path === 'SKILL.md') as SkillFile;
  const parsed = parseSkillMarkdown(directoryName, skill.bytes);
  if (!parsed.ok) return refuse(parsed.code, 'SKILL.md');

  // 3. Resources are inert UTF-8 text: fatal decode, no NUL, no BOM.
  const resources = new Map<string, string>();
  for (const file of owned) {
    if (file.path === 'SKILL.md') continue;
    try {
      const decoded = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(file.bytes);
      if (decoded.includes('\u0000') || decoded.startsWith('﻿')) return refuse('invalid-resource-text', file.path);
      resources.set(file.path, decoded);
    } catch {
      return refuse('invalid-resource-text', file.path);
    }
  }

  const ref: SkillRef = Object.freeze({ name: directoryName, digest: computeDigest(directoryName, owned) });
  const bundle: PreparedSkillBundle = Object.freeze({
    ref,
    summary: Object.freeze({ name: parsed.frontmatter.name, description: parsed.frontmatter.description }),
    frontmatter: parsed.frontmatter,
    instructions: parsed.body,
    resource: (path: string) => resources.get(path),
  });
  return { ok: true, bundle };
}

/** Runtime resolution by exact {name, digest}; never by path or ambient name. */
export interface SkillArtifactSource {
  list(): readonly PreparedSkillBundle[];
  resolve(ref: SkillRef): PreparedSkillBundle | undefined;
}

export type CreateSkillArtifactSourceResult =
  | { ok: true; source: SkillArtifactSource }
  | { ok: false; code: 'too-many-bundles' | 'duplicate-name'; name?: string };

export function createSkillArtifactSource(bundles: readonly PreparedSkillBundle[]): CreateSkillArtifactSourceResult {
  if (bundles.length > SKILL_BUNDLE_LIMITS.eligibleBundles) return { ok: false, code: 'too-many-bundles' };
  const byName = new Map<string, PreparedSkillBundle>();
  for (const bundle of bundles) {
    if (byName.has(bundle.ref.name)) return { ok: false, code: 'duplicate-name', name: bundle.ref.name };
    byName.set(bundle.ref.name, bundle);
  }
  const list = Object.freeze([...bundles]);
  return {
    ok: true,
    source: Object.freeze({
      list: () => list,
      resolve: (ref: SkillRef) => {
        const found = byName.get(ref.name);
        return found !== undefined && found.ref.digest === ref.digest ? found : undefined;
      },
    }),
  };
}
