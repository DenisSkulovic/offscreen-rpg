import assert from 'node:assert/strict';
import { test } from 'vitest';
import { crc32, inflateSync } from 'node:zlib';
import { greyPng } from './scripted-png.mapper.js';

test('PIX-56 the scripted image is a whole grey RGB PNG of the requested size', () => {
  const bytes = Buffer.from(greyPng(3, 2));
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  const chunks: [string, Buffer][] = [];
  for (let at = 8; at < bytes.length;) {
    const length = bytes.readUInt32BE(at);
    const typed = bytes.subarray(at + 4, at + 8 + length);
    assert.equal(bytes.readUInt32BE(at + 8 + length), crc32(typed));
    chunks.push([typed.toString('latin1', 0, 4), typed.subarray(4)]);
    at += 12 + length;
  }
  assert.deepEqual(
    chunks.map(([type]) => type),
    ['IHDR', 'IDAT', 'IEND'],
  );
  assert.equal(chunks[0]?.[1].toString('hex'), '00000003000000020802000000');
  assert.equal(
    inflateSync(chunks[1]?.[1] ?? Buffer.alloc(0)).toString('hex'),
    '00808080808080808080'.repeat(2),
  );
  assert.equal(chunks[2]?.[1].length, 0);
});
