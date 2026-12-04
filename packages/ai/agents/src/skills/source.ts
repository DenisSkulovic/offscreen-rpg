// Directory adapter for explicitly passed, trusted, immutable skill directories (SKL §5).
// Path in, {path, bytes}[] out. Never traverses symlinks; bounds count and size before reading.
import { constants } from 'node:fs';
import { lstat, open, opendir } from 'node:fs/promises';
import path from 'node:path';
import {
  createSkillArtifactSource,
  prepareSkillBundle,
  SKILL_BUNDLE_LIMITS,
  type CreateSkillArtifactSourceResult,
  type PreparedSkillBundle,
  type SkillBundleRefusal,
  type SkillFile,
} from './bundle.js';

export type ReadSkillDirectoryResult =
  | { ok: true; files: SkillFile[] }
  | { ok: false; code: 'not-a-directory' | 'symlink' | 'special-file' | 'hard-link' | 'too-many-entries' | 'too-large' | 'unreadable' | 'changed' };

export type DirectorySkillSourceResult =
  | CreateSkillArtifactSourceResult
  | { ok: false; code: SkillBundleRefusal | ReadSkillDirectoryResultCode; directory: string };
type ReadSkillDirectoryResultCode = Extract<ReadSkillDirectoryResult, { ok: false }>['code'];

// Directory entries are bounded separately from files so an empty-directory flood cannot pass.
const MAX_ENTRIES = SKILL_BUNDLE_LIMITS.files * 2;
const MAX_DEPTH = SKILL_BUNDLE_LIMITS.pathSegments - 1;

export async function readSkillDirectory(directory: string): Promise<ReadSkillDirectoryResult> {
  const fail = (code: ReadSkillDirectoryResultCode): ReadSkillDirectoryResult => ({ ok: false, code });
  const files: SkillFile[] = [];
  let entries = 0;
  let total = 0;

  // 1. Each level is lstat-checked (never followed) and enumerated with a hard entry bound.
  async function walk(absolute: string, relative: string, depth: number): Promise<ReadSkillDirectoryResult | undefined> {
    let handle;
    try {
      handle = await opendir(absolute);
      for await (const entry of handle) {
        entries += 1;
        if (entries > MAX_ENTRIES) return fail('too-many-entries');
        const childAbsolute = path.join(absolute, entry.name);
        const childRelative = relative === '' ? entry.name : `${relative}/${entry.name}`;
        const stats = await lstat(childAbsolute);
        if (stats.isSymbolicLink()) return fail('symlink');
        if (stats.isDirectory()) {
          if (depth >= MAX_DEPTH) return fail('too-many-entries');
          const nested = await walk(childAbsolute, childRelative, depth + 1);
          if (nested !== undefined) return nested;
          continue;
        }
        if (!stats.isFile()) return fail('special-file');
        if (stats.nlink > 1) return fail('hard-link');
        // 2. Size is checked from stat before any byte is read, and again on the actual read.
        if (stats.size > 64 * 1024) return fail('too-large');
        total += stats.size;
        if (total > SKILL_BUNDLE_LIMITS.bundleBytes || files.length >= SKILL_BUNDLE_LIMITS.files) {
          return fail(total > SKILL_BUNDLE_LIMITS.bundleBytes ? 'too-large' : 'too-many-entries');
        }
        const file = await open(childAbsolute, constants.O_RDONLY | constants.O_NOFOLLOW);
        try {
          const opened = await file.stat();
          if (opened.ino !== stats.ino || opened.dev !== stats.dev || opened.size !== stats.size) return fail('changed');
          const buffer = Buffer.alloc(stats.size + 1);
          const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
          if (bytesRead !== stats.size) return fail('changed');
          files.push({ path: childRelative, bytes: Uint8Array.from(buffer.subarray(0, bytesRead)) });
        } finally {
          await file.close();
        }
      }
    } catch {
      return fail('unreadable');
    } finally {
      await handle?.close().catch(() => undefined);
    }
    return undefined;
  }

  try {
    const root = await lstat(directory);
    if (root.isSymbolicLink()) return fail('symlink');
    if (!root.isDirectory()) return fail('not-a-directory');
  } catch {
    return fail('unreadable');
  }
  const refused = await walk(directory, '', 0);
  return refused ?? { ok: true, files };
}

/** Prepares every trusted bundle directory once; the directory basename is the skill name. */
export async function createDirectorySkillSource(directories: readonly string[]): Promise<DirectorySkillSourceResult> {
  const bundles: PreparedSkillBundle[] = [];
  for (const directory of directories.slice(0, SKILL_BUNDLE_LIMITS.eligibleBundles + 1)) {
    const read = await readSkillDirectory(directory);
    if (!read.ok) return { ok: false, code: read.code, directory };
    const prepared = prepareSkillBundle(path.basename(directory), read.files);
    if (!prepared.ok) return { ok: false, code: prepared.code, directory };
    bundles.push(prepared.bundle);
  }
  return createSkillArtifactSource(bundles);
}
