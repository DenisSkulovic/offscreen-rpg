// A stdout stream that keeps what is written to it instead of writing.
import { Writable } from 'node:stream';
import { z } from 'zod';

export function fakeStdout({
  writableNeedDrain = false,
  writableLength = 0,
} = {}) {
  const writes: string[] = [];
  // The destination reads only what is defined on the stream here.
  const stream = z
    .custom<NodeJS.WriteStream>((value) => value instanceof Writable)
    .parse(
      new Writable({
        write: (_chunk, _encoding, done) => {
          done();
        },
      }),
    );
  Object.defineProperty(stream, 'write', {
    writable: true,
    value: (line: string) => {
      writes.push(line);
      return true;
    },
  });
  Object.defineProperty(stream, 'writableNeedDrain', {
    value: writableNeedDrain,
  });
  Object.defineProperty(stream, 'writableLength', { value: writableLength });
  return { stream, writes };
}
