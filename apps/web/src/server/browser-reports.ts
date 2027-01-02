import 'server-only';
import { z } from 'zod';
import { REQUEST_BODY_LIMIT_BYTES } from '../config/request-body-limit';
import { isRoute } from '../telemetry/routes';
import { VITAL_NAMES, type VitalName } from '../telemetry/vitals';
import { senderOf } from './client-address';

/** Policy (WEB-52, WEB-53): the largest report body read, and the reports recorded per second. */
export const REPORT_LIMIT_BYTES = REQUEST_BODY_LIMIT_BYTES;
const REPORTS_PER_SECOND = 50;
/** Policy (WEB-91, WEB-92): what one sender's address may send, and the senders counted. */
const ADDRESS_LIMITS = { error: 10, vital: 20, refused: 10 };
const ADDRESSES_PER_SECOND = 1_000;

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

interface Counts {
  error: number;
  vital: number;
  refused: number;
}

/** The counts of one second (WEB-53, WEB-91), in memory only and dropped with it (WEB-92). */
function newSecond(second: number) {
  const senders = new Map<string, Counts>();
  return {
    second,
    recorded: 0,
    of(sender: string): Counts {
      // Senders beyond the limit share one count.
      const key =
        senders.has(sender) || senders.size < ADDRESSES_PER_SECOND
          ? sender
          : 'others';
      const counts = senders.get(key) ?? { error: 0, vital: 0, refused: 0 };
      senders.set(key, counts);
      return counts;
    },
  };
}

/** The report, or the status that refuses it (WEB-52). */
async function readReport(request: Request) {
  if (
    request.headers.get('content-type')?.split(';')[0] !== 'application/json'
  ) {
    return 415;
  }
  const text = await readLimited(request);
  if (text === undefined) {
    return 413;
  }
  const parsed = parse(text);
  return parsed?.success ? parsed.data : 400;
}

/**
 * The browser report endpoint (WEB-52 to WEB-54): a JSON report within the size limit that matches
 * the schema exactly, within the limits of its sender's address and at most `REPORTS_PER_SECOND`
 * accepted per one-second window in this process.
 */
export function createReportHandler(
  sink: ReportSink,
  now: () => number = Date.now,
) {
  let current = newSecond(-1);
  /** The counts of the present second; never held across a wait. */
  const present = () => {
    const second = Math.floor(now() / 1000);
    current = current.second === second ? current : newSecond(second);
    return current;
  };
  return async (request: Request): Promise<Response> => {
    const sender = senderOf(request.headers.get('x-forwarded-for'));
    if (present().of(sender).refused >= ADDRESS_LIMITS.refused) {
      return refused(429);
    }
    const accepted = await readReport(request);
    // A body arrives at its sender's pace, so it counts in the second it is recorded in.
    const window = present();
    const counts = window.of(sender);
    if (typeof accepted === 'number') {
      if (counts.refused >= ADDRESS_LIMITS.refused) {
        return refused(429);
      }
      counts.refused += 1;
      return refused(accepted);
    }
    if (
      counts[accepted.type] >= ADDRESS_LIMITS[accepted.type] ||
      window.recorded >= REPORTS_PER_SECOND
    ) {
      return refused(429);
    }
    counts[accepted.type] += 1;
    window.recorded += 1;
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
