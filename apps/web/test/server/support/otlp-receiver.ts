import { createServer, type ServerHttp2Stream } from 'node:http2';
import type { AddressInfo } from 'node:net';

export type Signal = 'logs' | 'metrics' | 'traces';

export interface ExportedSpan {
  readonly scope: string;
  readonly name: string;
  readonly kind: number;
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId: string;
  readonly attributes: Readonly<Record<string, string | number | boolean>>;
}

export interface ExportedLog {
  readonly body: string;
  readonly traceId: string;
  readonly attributes: Readonly<Record<string, string | number | boolean>>;
}

export interface HistogramPoint {
  readonly count: number;
  readonly attributes: Readonly<Record<string, string | number | boolean>>;
}

export interface OtlpReceiver {
  readonly endpoint: string;
  /** The text of every request of a signal, for searching for values that must be absent. */
  bodies(signal: Signal): string;
  spans(): ExportedSpan[];
  logs(): ExportedLog[];
  /** The points of a histogram in the latest export that has it (cumulative totals). */
  histogram(name: string): HistogramPoint[];
  close(): Promise<void>;
}

/** Protobuf fields of one message: each field number's values, in order. */
type Fields = Map<number, (Buffer | bigint)[]>;

function readVarint(buffer: Buffer, at: number): [bigint, number] {
  let value = 0n;
  let shift = 0n;
  let index = at;
  for (;;) {
    const byte = buffer[index++] ?? 0;
    value |= BigInt(byte & 0x7f) << shift;
    shift += 7n;
    if (byte < 0x80) {
      return [value, index];
    }
  }
}

/** The protobuf wire format, enough for OTLP: varints, 64-bit, length-delimited and 32-bit. */
function fields(buffer: Buffer): Fields {
  const found: Fields = new Map();
  let at = 0;
  while (at < buffer.length) {
    const [key, next] = readVarint(buffer, at);
    at = next;
    const field = Number(key >> 3n);
    const wire = Number(key & 7n);
    let value: Buffer | bigint;
    if (wire === 0) {
      [value, at] = readVarint(buffer, at);
    } else if (wire === 1) {
      value = buffer.subarray(at, at + 8);
      at += 8;
    } else if (wire === 2) {
      const [length, start] = readVarint(buffer, at);
      value = buffer.subarray(start, start + Number(length));
      at = start + Number(length);
    } else {
      value = buffer.subarray(at, at + 4);
      at += 4;
    }
    found.set(field, [...(found.get(field) ?? []), value]);
  }
  return found;
}

const all = (message: Fields, field: number) =>
  (message.get(field) ?? []).filter((value) => Buffer.isBuffer(value));
const one = (message: Fields, field: number) => all(message, field)[0];
const text = (message: Fields, field: number) =>
  one(message, field)?.toString('utf8') ?? '';
const hex = (message: Fields, field: number) =>
  one(message, field)?.toString('hex') ?? '';

/** An OTLP AnyValue: string, bool, int or double. */
function anyValue(buffer: Buffer | undefined): string | number | boolean {
  const value = fields(buffer ?? Buffer.alloc(0));
  const string = one(value, 1);
  if (string) {
    return string.toString('utf8');
  }
  const bool = value.get(2)?.[0];
  if (typeof bool === 'bigint') {
    return bool === 1n;
  }
  const int = value.get(3)?.[0];
  if (typeof int === 'bigint') {
    return Number(int);
  }
  const double = one(value, 4);
  return double ? double.readDoubleLE(0) : '';
}

function attributes(message: Fields, field: number) {
  return Object.fromEntries(
    all(message, field).map((pair) => {
      const keyValue = fields(pair);
      return [text(keyValue, 1), anyValue(one(keyValue, 2))];
    }),
  );
}

/** The gRPC message of one request: a 5-byte frame header, then the protobuf message. */
const message = (body: Buffer) => fields(body.subarray(5));

function decodeSpans(body: Buffer): ExportedSpan[] {
  return all(message(body), 1).flatMap((resourceSpans) =>
    all(fields(resourceSpans), 2).flatMap((scopeSpans) => {
      const scope = fields(scopeSpans);
      const scopeName = text(fields(one(scope, 1) ?? Buffer.alloc(0)), 1);
      return all(scope, 2).map((encoded) => {
        const span = fields(encoded);
        return {
          scope: scopeName,
          name: text(span, 5),
          kind: Number(span.get(6)?.[0] ?? 0n),
          traceId: hex(span, 1),
          spanId: hex(span, 2),
          parentSpanId: hex(span, 4),
          attributes: attributes(span, 9),
        };
      });
    }),
  );
}

function decodeLogs(body: Buffer): ExportedLog[] {
  return all(message(body), 1).flatMap((resourceLogs) =>
    all(fields(resourceLogs), 2).flatMap((scopeLogs) =>
      all(fields(scopeLogs), 2).map((encoded) => {
        const record = fields(encoded);
        return {
          body: String(anyValue(one(record, 5))),
          traceId: hex(record, 9),
          attributes: attributes(record, 6),
        };
      }),
    ),
  );
}

function decodeHistogram(body: Buffer, name: string): HistogramPoint[] {
  return all(message(body), 1).flatMap((resourceMetrics) =>
    all(fields(resourceMetrics), 2).flatMap((scopeMetrics) =>
      all(fields(scopeMetrics), 2)
        .map(fields)
        .filter((metric) => text(metric, 1) === name)
        .flatMap((metric) =>
          all(fields(one(metric, 9) ?? Buffer.alloc(0)), 1).map((encoded) => {
            const point = fields(encoded);
            return {
              count: Number(one(point, 4)?.readBigUInt64LE(0) ?? 0n),
              attributes: attributes(point, 9),
            };
          }),
        ),
    ),
  );
}

/** A fake OTLP/gRPC endpoint that accepts every export and keeps its requests. */
export async function startOtlpReceiver(): Promise<OtlpReceiver> {
  const received: Record<Signal, Buffer[]> = {
    logs: [],
    metrics: [],
    traces: [],
  };
  const server = createServer();
  server.on('stream', (stream: ServerHttp2Stream, headers) => {
    const chunks: Buffer[] = [];
    stream.on('data', (chunk: Buffer) => chunks.push(chunk));
    stream.on('end', () => {
      const path = String(headers[':path']);
      let signal: Signal = 'traces';
      if (path.includes('LogsService')) {
        signal = 'logs';
      } else if (path.includes('MetricsService')) {
        signal = 'metrics';
      }
      received[signal].push(Buffer.concat(chunks));
      stream.respond(
        { ':status': 200, 'content-type': 'application/grpc' },
        { waitForTrailers: true },
      );
      stream.on('wantTrailers', () => {
        stream.sendTrailers({ 'grpc-status': '0' });
      });
      stream.end(Buffer.alloc(5));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    endpoint: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`,
    bodies: (signal) =>
      received[signal].map((body) => body.toString('latin1')).join('\n'),
    spans: () => received.traces.flatMap(decodeSpans),
    logs: () => received.logs.flatMap(decodeLogs),
    histogram: (name) =>
      received.metrics
        .map((body) => decodeHistogram(body, name))
        .filter((points) => points.length > 0)
        .at(-1) ?? [],
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          resolve();
        });
      }),
  };
}
