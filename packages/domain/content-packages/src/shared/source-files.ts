import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';

function rejectPath(logicalPath: string, boundary: string): never {
  throw new Error(`Source read ${boundary}: ${logicalPath}`);
}

function assertRelativeWithinRoot(
  root: string,
  candidate: string,
  logicalPath: string,
) {
  const fromRoot = relative(root, candidate);
  if (
    !fromRoot ||
    isAbsolute(fromRoot) ||
    fromRoot === '..' ||
    fromRoot.startsWith(`..${sep}`)
  ) {
    rejectPath(logicalPath, 'path escapes source directory');
  }
}

function parseLogicalPath(logicalPath: string): string[] {
  if (
    !logicalPath ||
    logicalPath.includes('\0') ||
    logicalPath.includes('\\')
  ) {
    rejectPath(logicalPath || '(empty)', 'path is invalid');
  }
  if (isAbsolute(logicalPath)) {
    rejectPath(logicalPath, 'path must be relative');
  }
  const components = logicalPath.split('/');
  for (const component of components) {
    if (component === '' || component === '.' || component === '..') {
      rejectPath(logicalPath, 'path is invalid');
    }
  }
  return components;
}

function openReadFlags(): number {
  let flags = constants.O_RDONLY;
  if (typeof constants.O_NOFOLLOW === 'number') {
    flags |= constants.O_NOFOLLOW;
  }
  if (typeof constants.O_NONBLOCK === 'number') {
    flags |= constants.O_NONBLOCK;
  }
  return flags;
}

export async function readSourceFile(
  root: string,
  logicalPath: string,
  maximumBytes: number,
): Promise<Buffer> {
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 0) {
    rejectPath(logicalPath, 'byte limit is invalid');
  }

  const components = parseLogicalPath(logicalPath);
  const candidate = resolve(root, ...components);
  assertRelativeWithinRoot(root, candidate, logicalPath);

  let current = root;
  let finalMetadata: Awaited<ReturnType<typeof lstat>> | undefined;
  for (const [index, component] of components.entries()) {
    const next = resolve(current, component);
    const metadata = await lstat(next);
    if (metadata.isSymbolicLink()) {
      rejectPath(logicalPath, 'rejects symbolic link');
    }
    const isFinal = index === components.length - 1;
    if (isFinal) {
      if (!metadata.isFile()) {
        rejectPath(logicalPath, 'requires a regular file');
      }
      finalMetadata = metadata;
    } else if (!metadata.isDirectory()) {
      rejectPath(logicalPath, 'requires intermediate directories');
    }
    current = next;
  }

  if (!finalMetadata) {
    rejectPath(logicalPath, 'requires a regular file');
  }

  const canonical = await realpath(candidate);
  if (canonical !== candidate) {
    rejectPath(logicalPath, 'path escapes source directory');
  }
  assertRelativeWithinRoot(root, canonical, logicalPath);

  if (finalMetadata.size > maximumBytes) {
    rejectPath(logicalPath, `exceeds byte limit of ${String(maximumBytes)}`);
  }

  const handle = await open(candidate, openReadFlags());
  try {
    const opened = await handle.stat();
    if (!opened.isFile()) {
      rejectPath(logicalPath, 'requires a regular file');
    }
    if (opened.dev !== finalMetadata.dev || opened.ino !== finalMetadata.ino) {
      rejectPath(logicalPath, 'file identity changed');
    }
    if (opened.size > maximumBytes) {
      rejectPath(logicalPath, `exceeds byte limit of ${String(maximumBytes)}`);
    }

    // One byte past the opened size detects a file that grew after it was opened.
    const buffer = Buffer.alloc(opened.size + 1);
    let offset = 0;
    while (offset < buffer.byteLength) {
      const { bytesRead } = await handle.read(
        buffer,
        offset,
        buffer.byteLength - offset,
        offset,
      );
      if (bytesRead === 0) {
        break;
      }
      offset += bytesRead;
    }
    if (offset !== opened.size) {
      rejectPath(logicalPath, 'changed size while reading');
    }
    return buffer.subarray(0, offset);
  } finally {
    await handle.close();
  }
}
