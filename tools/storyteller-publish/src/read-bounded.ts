import { open, readFile } from 'node:fs/promises';

export class ReleaseValidationError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

const textDecoder = new TextDecoder('utf-8', { fatal: true });

export function decodeUtf8Fatal(bytes: Buffer): string {
  if (bytes.includes(0)) {
    throw new ReleaseValidationError('nul-byte', 'file contains a NUL byte');
  }
  try {
    return textDecoder.decode(bytes);
  } catch {
    throw new ReleaseValidationError('invalid-utf8', 'file is not valid UTF-8');
  }
}

export async function readBoundedBytes(
  filePath: string,
  maxBytes: number,
): Promise<Buffer> {
  const handle = await open(filePath, 'r');
  try {
    const stat = await handle.stat();
    if (stat.size > maxBytes) {
      throw new ReleaseValidationError(
        'file-too-large',
        `file exceeds ${maxBytes} bytes`,
      );
    }
    if (stat.size === 0) {
      throw new ReleaseValidationError('empty-file', 'file is empty');
    }
    const buffer = Buffer.alloc(stat.size);
    const { bytesRead } = await handle.read(buffer, 0, stat.size, 0);
    if (bytesRead !== stat.size) {
      throw new ReleaseValidationError('read-error', 'short read');
    }
    return buffer;
  } finally {
    await handle.close();
  }
}

export async function readBoundedUtf8(
  filePath: string,
  maxBytes: number,
): Promise<string> {
  return decodeUtf8Fatal(await readBoundedBytes(filePath, maxBytes));
}

/** One-shot read for small JSON manifests (size already checked). */
export async function readUtf8File(filePath: string): Promise<string> {
  return decodeUtf8Fatal(await readFile(filePath));
}