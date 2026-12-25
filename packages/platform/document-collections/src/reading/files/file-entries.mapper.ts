import type { FileEntry, ListOptions } from '@mastra/core/workspace';
import { pathViolation } from '../../writing/editions/path.rules.js';

export interface Listed {
  readonly path: string;
  readonly utf8Bytes: number;
  readonly modifiedAt: string;
}

interface Listing {
  readonly entries: Map<string, FileEntry>;
  readonly extensions: readonly string[] | undefined;
  readonly recursive: boolean;
  readonly maxDepth: number;
}

/**
 * Maps a mount-relative path to a logical path: '' is the root, `undefined` is a path no
 * document can have (traversal, backslash, control characters, non-NFC...).
 */
export function toLogicalPath(path: string): string | undefined {
  const trimmed = path.replace(/^\/+/, '').replace(/\/+$/, '');
  if (trimmed === '' || trimmed === '.') {
    return '';
  }
  return pathViolation(trimmed) === undefined ? trimmed : undefined;
}

export function toBasename(logical: string): string {
  return logical === '' ? '/' : (logical.split('/').pop() ?? logical);
}

/** The entries of `directory` from the rows under it. */
export function toFileEntries(
  rows: readonly Listed[],
  directory: string,
  options?: ListOptions,
): FileEntry[] {
  const prefix = directory === '' ? '' : `${directory}/`;
  const listing = toListing(options);
  for (const row of rows) {
    addRow(listing, row.path.slice(prefix.length).split('/'), row.utf8Bytes);
  }
  return [...listing.entries.values()];
}

function toListing(options: ListOptions | undefined): Listing {
  return {
    entries: new Map(),
    extensions:
      options?.extension === undefined
        ? undefined
        : [options.extension]
            .flat()
            .map((ext) => (ext.startsWith('.') ? ext : `.${ext}`)),
    recursive: options?.recursive === true,
    maxDepth: options?.maxDepth ?? Number.POSITIVE_INFINITY,
  };
}

/** Adds the files and directories one row's path implies, down to the listed depth. */
function addRow(listing: Listing, segments: string[], size: number): void {
  const { entries, extensions, recursive, maxDepth } = listing;
  // Mastra's LocalFilesystem lists `maxDepth` levels below the top level (checked in N01).
  const limit = recursive ? Math.min(segments.length, maxDepth + 1) : 1;
  for (let depth = 1; depth <= limit; depth += 1) {
    const relative = segments.slice(0, depth).join('/');
    const name = recursive ? relative : (segments[depth - 1] ?? relative);
    if (depth < segments.length) {
      if (!entries.has(relative)) {
        entries.set(relative, { name, type: 'directory' });
      }
    } else if (
      extensions === undefined ||
      extensions.some((ext) => relative.endsWith(ext))
    ) {
      entries.set(relative, { name, type: 'file', size });
    }
  }
}
