import { createHash } from 'node:crypto';
import type { AcquireOutcome } from './image-generator.types.js';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const TYPES = new Set(['image/jpeg', 'image/png']);

function startsWith(bytes: Uint8Array, prefix: readonly number[]): boolean {
  return prefix.every((byte, index) => bytes[index] === byte);
}

function u16(bytes: Uint8Array, at: number): number {
  return ((bytes[at] ?? 0) << 8) | (bytes[at + 1] ?? 0);
}

function pngSize(
  bytes: Uint8Array,
): { width: number; height: number } | undefined {
  if (bytes.byteLength < 24) {
    return undefined;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunk = String.fromCharCode(...bytes.subarray(12, 16));
  return chunk === 'IHDR'
    ? { width: view.getUint32(16), height: view.getUint32(20) }
    : undefined;
}

/** Start-of-frame markers: C0 to CF except DHT (C4), JPG (C8) and DAC (CC). */
function isStartOfFrame(marker: number): boolean {
  return (
    marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)
  );
}

/** Walks the JPEG segments to the first start-of-frame and reads its dimensions. */
function jpegSize(
  bytes: Uint8Array,
): { width: number; height: number } | undefined {
  let at = 2;
  while (at + 4 <= bytes.byteLength) {
    if (bytes[at] !== 0xff) {
      return undefined;
    }
    const marker = bytes[at + 1] ?? 0;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) {
      return undefined;
    }
    const length = u16(bytes, at + 2);
    if (isStartOfFrame(marker)) {
      return at + 9 <= bytes.byteLength
        ? { height: u16(bytes, at + 5), width: u16(bytes, at + 7) }
        : undefined;
    }
    at += 2 + length;
  }
  return undefined;
}

function mediaType(declared: string | null): string {
  return declared?.split(';')[0]?.trim().toLowerCase() ?? '';
}

/** PIX-14: type, signature and dimensions must all agree before an image counts as acquired. */
export function validateImage(
  bytes: Uint8Array,
  declaredType: string | null,
  expected: { readonly width: number; readonly height: number },
): AcquireOutcome {
  const type = mediaType(declaredType);
  if (!TYPES.has(type)) {
    return { kind: 'invalid', reason: 'type' };
  }
  const png = type === 'image/png';
  const signature = png ? PNG_SIGNATURE : [0xff, 0xd8, 0xff];
  if (!startsWith(bytes, signature)) {
    return { kind: 'invalid', reason: 'signature' };
  }
  const size = png ? pngSize(bytes) : jpegSize(bytes);
  if (size?.width !== expected.width || size.height !== expected.height) {
    return { kind: 'invalid', reason: 'dimensions' };
  }
  return {
    kind: 'acquired',
    bytes,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    contentType: png ? 'image/png' : 'image/jpeg',
    width: size.width,
    height: size.height,
  };
}
