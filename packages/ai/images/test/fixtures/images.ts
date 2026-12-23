/** A minimal JPEG: SOI, an APP0 segment, then SOF0 with the given dimensions. */
export function jpeg(width: number, height: number): Uint8Array {
  const app0 = [0xff, 0xe0, 0x00, 0x10, ...Buffer.from('JFIF\0')];
  app0.push(1, 1, 0, 0, 1, 0, 1, 0, 0);
  const sof0 = [0xff, 0xc0, 0x00, 0x11, 0x08];
  sof0.push(height >> 8, height & 0xff, width >> 8, width & 0xff);
  sof0.push(0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1);
  return new Uint8Array([0xff, 0xd8, ...app0, ...sof0, 0xff, 0xd9]);
}

/** A PNG signature and IHDR with the given dimensions. */
export function png(width: number, height: number): Uint8Array {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return new Uint8Array(b);
}
