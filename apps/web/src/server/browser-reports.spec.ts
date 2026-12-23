// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  createReportHandler,
  REPORT_LIMIT_BYTES,
  REPORTS_PER_SECOND,
  VITAL_BOUNDARIES,
  type ReportSink,
} from './browser-reports';

const ENDPOINT = 'http://web.test/browser-reports';

function setup(now = () => 1_000) {
  const sink = { vital: vi.fn(), error: vi.fn() } satisfies ReportSink;
  return { sink, handle: createReportHandler(sink, now) };
}

const post = (body: string, contentType = 'application/json') =>
  new Request(ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': contentType },
    body,
  });

const vital = {
  type: 'vital',
  name: 'LCP',
  value: 1234.5,
  route: '/stories/[storyId]',
};
const error = {
  type: 'error',
  errorClass: 'TypeError',
  reference: '0123456789abcdef',
  route: '/home',
};

describe('WEB-52 the report endpoint accepts only a schema-exact JSON report within the size limit', () => {
  it.each([
    ['a wrong content type', post(JSON.stringify(vital), 'text/plain')],
    ['a body that is not JSON', post('{"type":')],
    ['an extra key', post(JSON.stringify({ ...vital, url: '/stories/1' }))],
    ['an unknown metric', post(JSON.stringify({ ...vital, name: 'FID' }))],
    ['a negative value', post(JSON.stringify({ ...vital, value: -1 }))],
    [
      'a path instead of a template',
      post(JSON.stringify({ ...vital, route: '/stories/1' })),
    ],
    [
      'an error message as class',
      post(
        JSON.stringify({ ...error, errorClass: 'cannot read x of undefined' }),
      ),
    ],
    [
      'a malformed reference',
      post(JSON.stringify({ ...error, reference: 'user@example.com' })),
    ],
    ['a missing key', post(JSON.stringify({ type: 'error', route: '/home' }))],
    [
      'a body over the size limit',
      post(
        JSON.stringify({ ...vital, padding: 'x'.repeat(REPORT_LIMIT_BYTES) }),
      ),
    ],
  ])(
    'refuses %s with a 4xx status and records nothing',
    async (...[, request]) => {
      const { sink, handle } = setup();
      const response = await handle(request);
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(response.status).toBeLessThan(500);
      expect(sink.vital).not.toHaveBeenCalled();
      expect(sink.error).not.toHaveBeenCalled();
    },
  );

  it('refuses a body over the size limit before reading all of it', async () => {
    const { handle } = setup();
    let pulled = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(1024).fill(32));
        if (pulled > 1_000) {
          controller.close();
        }
      },
    });
    const response = await handle(
      new Request(ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        duplex: 'half',
      } as RequestInit),
    );
    expect(response.status).toBe(413);
    expect(pulled).toBeLessThan(10);
  });
});

describe('WEB-54 an accepted report becomes one observation or one record by route template', () => {
  it('records a vital once, by route template, in seconds', async () => {
    const { sink, handle } = setup();
    const response = await handle(post(JSON.stringify(vital)));
    expect(response.status).toBe(204);
    expect(sink.vital).toHaveBeenCalledTimes(1);
    expect(sink.vital).toHaveBeenCalledWith(
      'LCP',
      '/stories/[storyId]',
      1.2345,
    );
    expect(sink.error).not.toHaveBeenCalled();
  });

  it('records layout shift unscaled', async () => {
    const { sink, handle } = setup();
    await handle(post(JSON.stringify({ ...vital, name: 'CLS', value: 0.05 })));
    expect(sink.vital).toHaveBeenCalledWith('CLS', '/stories/[storyId]', 0.05);
  });

  it('records an error once with its route template, class and reference', async () => {
    const { sink, handle } = setup();
    const response = await handle(post(JSON.stringify(error)));
    expect(response.status).toBe(204);
    expect(sink.error).toHaveBeenCalledTimes(1);
    expect(sink.error).toHaveBeenCalledWith(
      '/home',
      'TypeError',
      '0123456789abcdef',
    );
    expect(sink.vital).not.toHaveBeenCalled();
  });
});

describe('WEB-53 reports beyond the per-process rate limit', () => {
  it('answer 429 and record nothing, until the next second', async () => {
    let now = 5_000;
    const { sink, handle } = setup(() => now);
    for (let i = 0; i < REPORTS_PER_SECOND; i += 1) {
      expect((await handle(post(JSON.stringify(vital)))).status).toBe(204);
    }
    expect((await handle(post(JSON.stringify(vital)))).status).toBe(429);
    expect(sink.vital).toHaveBeenCalledTimes(REPORTS_PER_SECOND);
    now += 1_000;
    expect((await handle(post(JSON.stringify(vital)))).status).toBe(204);
  });
});

describe('WEB-54 WEB-56 vitals are recorded in buckets that resolve the Core Web Vitals thresholds', () => {
  it.each([
    ['LCP', [2.5, 4]],
    ['INP', [0.2, 0.5]],
    ['CLS', [0.1, 0.25]],
  ] as const)(
    '%s has bucket edges at its good and poor thresholds, in recorded units',
    (name, thresholds) => {
      const edges = VITAL_BOUNDARIES[name];
      for (const threshold of thresholds) {
        expect(edges).toContain(threshold);
      }
      expect([...edges].sort((a, b) => a - b)).toEqual(edges);
      // At least two edges below "good": a p75 under the threshold is not one interpolated bucket.
      expect(
        edges.filter((edge) => edge < thresholds[0]).length,
      ).toBeGreaterThanOrEqual(2);
    },
  );
});
