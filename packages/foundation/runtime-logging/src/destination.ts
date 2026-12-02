export type RuntimeLogSink = (line: string) => void | boolean;

export const MAX_RECORD_UTF8_BYTES = 4096;

let defaultSinkConfigured = false;
let dropUntilStderrDrain = false;
let defaultStderrDisabled = false;

function installDefaultStderrHandlers(): void {
  if (defaultSinkConfigured) {
    return;
  }
  defaultSinkConfigured = true;
  process.stderr.on('error', () => {
    defaultStderrDisabled = true;
  });
  process.stderr.on('drain', () => {
    dropUntilStderrDrain = false;
  });
}

export function defaultStderrSink(line: string): void {
  installDefaultStderrHandlers();
  if (defaultStderrDisabled || dropUntilStderrDrain) {
    return;
  }
  try {
    const accepted = process.stderr.write(line);
    if (accepted === false) {
      dropUntilStderrDrain = true;
    }
  } catch {
    defaultStderrDisabled = true;
  }
}

export function forwardLine(sink: RuntimeLogSink, line: string): void {
  try {
    sink(line);
  } catch {
    /* boundary holds */
  }
}

export function createPinoDestination(
  sink: RuntimeLogSink,
): { write(encoded: string): void } {
  return {
    write(encoded: string): void {
      if (typeof encoded !== 'string') {
        return;
      }
      if (!encoded.endsWith('\n')) {
        return;
      }
      if (Buffer.byteLength(encoded, 'utf8') > MAX_RECORD_UTF8_BYTES) {
        return;
      }
      forwardLine(sink, encoded);
    },
  };
}