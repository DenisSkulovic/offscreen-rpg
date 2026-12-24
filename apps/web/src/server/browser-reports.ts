import 'server-only';
import { z } from 'zod';
import { isRoute } from '../telemetry/routes';
import { VITAL_NAMES, type VitalName } from '../telemetry/vitals';

/** Policy (WEB-52, WEB-53): the largest report body read, and the reports recorded per second. */
export const REPORT_LIMIT_BYTES = 4 * 1024;
export const REPORTS_PER_SECOND = 50;

const route = z.string().refine(isRoute);
const report = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('vital'),
    name: z.enum(VITAL_NAMES),
    // Milliseconds for LCP and INP, a unitless score for CLS; an hour bounds any real value.
    value: z.number().nonnegative().max(3_600_000),
    route,
  }),
  z.strictObject({
    type: z.literal('error'),
    errorClass: z.string().regex(/^[A-Za-z_$][\w$]{0,63}$/),
    reference: z.string().regex(/^[0-9a-f]{16}$/),
    route,
  }),
]);

/**
 * Histogram bucket edges for each vital as recorded (seconds; CLS unitless), dense around the Core
 * Web Vitals "good" and "poor" thresholds so a p75 near them is read accurately (WEB-56).
 */
export const VITAL_BOUNDARIES: Record<VitalName, readonly number[]> = {
  LCP: [0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10],
  INP: [0.05, 0.1, 0.15, 0.2, 0.3, 0.5, 0.75, 1],
  CLS: [0.01, 0.025, 0.05, 0.1, 0.15, 0.25, 0.5, 1],
};

/** Where accepted reports go (WEB-54): one observation, or one record. */
export interface ReportSink {
  vital(name: VitalName, route: string, value: number): void;
  error(route: string, errorClass: string, reference: string): void;
}

const refused = (status: number) => new Response(null, { status });

/** The body as text, or `undefined` once it exceeds the limit: never read past it. */
async function readLimited(request: Request): Promise<string | undefined> {
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > REPORT_LIMIT_BYTES) {
    return undefined;
  }
  if (request.body === null) {
    return '';
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    size += value.byteLength;
    if (size > REPORT_LIMIT_BYTES) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parse(text: string) {
  try {
    return report.safeParse(JSON.parse(text));
  } catch {
    return undefined;
  }
}

/**
 * The browser report endpoint (WEB-52 to WEB-54): a JSON report within the size limit that matches
 * the schema exactly, at most `REPORTS_PER_SECOND` per one-second window in this process.
 */
export function createReportHandler(
  sink: ReportSink,
  now: () => number = Date.now,
) {
  let window = { second: -1, count: 0 };
  return async (request: Request): Promise<Response> => {
    const second = Math.floor(now() / 1000);
    window = window.second === second ? window : { second, count: 0 };
    if (window.count >= REPORTS_PER_SECOND) {
      return refused(429);
    }
    window.count += 1;
    if (
      request.headers.get('content-type')?.split(';')[0] !== 'application/json'
    ) {
      return refused(415);
    }
    const text = await readLimited(request);
    if (text === undefined) {
      return refused(413);
    }
    const parsed = parse(text);
    if (!parsed?.success) {
      return refused(400);
    }
    const accepted = parsed.data;
    if (accepted.type === 'vital') {
      sink.vital(
        accepted.name,
        accepted.route,
        accepted.name === 'CLS' ? accepted.value : accepted.value / 1000,
      );
    } else {
      sink.error(accepted.route, accepted.errorClass, accepted.reference);
    }
    return new Response(null, { status: 204 });
  };
}
