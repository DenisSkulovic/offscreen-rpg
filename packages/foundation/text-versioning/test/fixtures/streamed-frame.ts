import zlib from 'node:zlib';

/** A streamed frame records its window in the header instead of the content size. */
export async function compressStreamed(
  text: string,
  windowLog: number,
): Promise<Buffer> {
  return await new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    const stream = zlib.createZstdCompress({
      params: { [zlib.constants.ZSTD_c_windowLog]: windowLog },
    });
    stream.on('data', (chunk: Buffer) => chunks.push(chunk));
    stream.on('end', () => {
      resolve(Buffer.concat(chunks));
    });
    stream.on('error', reject);
    stream.end(Buffer.from(text));
  });
}
