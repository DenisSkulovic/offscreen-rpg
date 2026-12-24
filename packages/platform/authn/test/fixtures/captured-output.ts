import { Console } from 'node:console';

/** Everything written to stdout and stderr while `run` executes; the writes still go out. */
export async function captureOutput<T>(run: () => Promise<T>) {
  const written: string[] = [];
  const streams = [process.stdout, process.stderr];
  const originals = streams.map((stream) => ({
    stream,
    write: stream.write.bind(stream),
  }));
  originals.forEach(({ stream, write }) => {
    stream.write = (chunk: string | Uint8Array, ...rest: never[]) => {
      written.push(String(chunk));
      return write(chunk, ...rest);
    };
  });
  // Vitest's own console bypasses the streams; this one writes to them, as in an application.
  const runnerConsole = globalThis.console;
  globalThis.console = new Console(process.stdout, process.stderr);
  try {
    return { result: await run(), output: written.join('') };
  } finally {
    globalThis.console = runnerConsole;
    originals.forEach(({ stream, write }) => (stream.write = write));
  }
}
