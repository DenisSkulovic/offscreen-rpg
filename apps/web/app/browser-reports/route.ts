import { metrics } from '@opentelemetry/api';
import { createLogger } from '@offscreen/observability';
import { readTelemetryConfig } from '@offscreen/observability/config';
import {
  createReportHandler,
  VITAL_BOUNDARIES,
} from '@/src/server/browser-reports';
import type { VitalName } from '@/src/telemetry/vitals';

const meter = metrics.getMeter('offscreen.web.vitals');
const histogram = (
  name: VitalName,
  metric: string,
  unit: string,
  what: string,
) =>
  meter.createHistogram(`offscreen.web.vitals.${metric}`, {
    unit,
    description: `${what} reported by browsers.`,
    advice: { explicitBucketBoundaries: [...VITAL_BOUNDARIES[name]] },
  });
const VITALS = {
  LCP: histogram(
    'LCP',
    'largest_contentful_paint',
    's',
    'Largest contentful paint',
  ),
  INP: histogram(
    'INP',
    'interaction_to_next_paint',
    's',
    'Interaction to next paint',
  ),
  CLS: histogram(
    'CLS',
    'cumulative_layout_shift',
    '1',
    'Cumulative layout shift',
  ),
};
const logger = createLogger({
  serviceName: 'game-web',
  level: readTelemetryConfig(process.env).level,
});

const handle = createReportHandler({
  vital: (name, route, value) => {
    VITALS[name].record(value, { 'http.route': route });
  },
  error: (route, errorClass, reference) => {
    logger.error({ route, errorClass, reference }, 'browser error');
  },
});

/** Browsers' Web Vitals and error reports (WEB-51 to WEB-54, WEB-79). */
export function POST(request: Request): Promise<Response> {
  return handle(request);
}
