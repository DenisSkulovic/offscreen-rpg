// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  createReportHandler,
  REPORT_LIMIT_BYTES,
  VITAL_BOUNDARIES,
  type ReportSink,
} from './browser-reports';

const ENDPOINT = 'http://web.test/browser-reports';

function setup(now = () => 1_000) {
  const sink = { vital: vi.fn(), error: vi.fn() } satisfies ReportSink;
  return { sink, handle: createReportHandler(sink, now) };
}

const post = (
  body: string,
  contentType = 'application/json',
  forwardedFor = '203.0.113.1',
) =>
  new Request(ENDPOINT, {
    method: 'POST',
    headers: {
      'content-type': contentType,
      'x-forwarded-for': forwardedFor,
    },
    body,
  });

const from = (forwardedFor: string, body: string) =>
  post(body, 'application/json', forwardedFor);

/** A different sender for every number. */
const sender = (n: number) => `10.0.${String(n >> 8)}.${String(n & 255)}`;

async function statuses(
  handle: (request: Request) => Promise<Response>,
  requests: Request[],
) {
  const answered: number[] = [];
  for (const request of requests) {
    answered.push((await handle(request)).status);
  }
  return answered;
}

const times = (count: number, make: (index: number) => Request) =>
  Array.from({ length: count }, (_, index) => make(index));

/** A report whose body arrives only when its sender says so. */
function slow(body: string, forwardedFor = '203.0.113.1') {
  let sending: ReadableStreamDefaultController<Uint8Array> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      sending = controller;
    },
  });
  const request = new Request(ENDPOINT, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': forwardedFor,
    },
    body: stream,
    duplex: 'half',
  } as RequestInit);
  const arrive = () => {
    sending?.enqueue(new TextEncoder().encode(body));
    sending?.close();
  };
  return { request, arrive };
}

/**
 * Starts `count` reports in each of four seconds and lets all their bodies arrive together in a
 * later one. Answers with how many got each status.
 */
async function arrivingTogether(
  count: number,
  make: (second: number, index: number) => ReturnType<typeof slow>,
) {
  let now = 5_000;
  const { handle } = setup(() => now);
  const answers: Promise<Response>[] = [];
  const bodies: ReturnType<typeof slow>[] = [];
  for (let second = 0; second < 4; second += 1) {
    now += 1_000;
    for (let index = 0; index < count; index += 1) {
      const body = make(second, index);
      bodies.push(body);
      answers.push(handle(body.request));
    }
  }
  now += 1_000;
  for (const body of bodies) {
    body.arrive();
  }
  const answered: Record<number, number> = {};
  for (const { status } of await Promise.all(answers)) {
    answered[status] = (answered[status] ?? 0) + 1;
  }
  return answered;
}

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
    const first = await statuses(
      handle,
      times(50, (n) => from(sender(n), JSON.stringify(vital))),
    );
    const beyond = await handle(from(sender(50), JSON.stringify(vital)));

    expect(first).toEqual(Array.from({ length: 50 }, () => 204));
    expect(beyond.status).toBe(429);
    expect(sink.vital).toHaveBeenCalledTimes(50);
    now += 1_000;
    expect((await handle(post(JSON.stringify(vital)))).status).toBe(204);
  });

  it('WEB-53 counts no refused report toward the limit', async () => {
    const { handle } = setup();

    await statuses(
      handle,
      times(60, (n) => from(sender(n), '{"type":')),
    );
    const accepted = await handle(post(JSON.stringify(vital)));

    expect(accepted.status).toBe(204);
  });
});

describe('WEB-91 one sender cannot use up the reports of others', () => {
  it.each([
    ['error', error, 10],
    ['vital', vital, 20],
  ])(
    'takes at most the %s limit of one address each second, and others still report',
    async (_kind, report, limit) => {
      let now = 5_000;
      const { handle } = setup(() => now);

      const own = await statuses(
        handle,
        times(limit + 1, () => post(JSON.stringify(report))),
      );
      const other = await handle(from('203.0.113.2', JSON.stringify(report)));
      now += 1_000;
      const later = await handle(post(JSON.stringify(report)));

      expect(own).toEqual([...Array.from({ length: limit }, () => 204), 429]);
      expect(other.status).toBe(204);
      expect(later.status).toBe(204);
    },
  );

  it('counts errors and vitals apart', async () => {
    const { handle } = setup();

    await statuses(
      handle,
      times(11, () => post(JSON.stringify(error))),
    );
    const accepted = await handle(post(JSON.stringify(vital)));

    expect(accepted.status).toBe(204);
  });

  it('reads nothing more from an address after its refusal limit', async () => {
    const { sink, handle } = setup();

    const answered = await statuses(
      handle,
      times(10, () => post('{"type":')),
    );
    const unread = post(JSON.stringify(vital));
    const beyond = await handle(unread);
    const other = await handle(from('203.0.113.2', JSON.stringify(vital)));

    expect(answered).toEqual(Array.from({ length: 10 }, () => 400));
    expect(beyond.status).toBe(429);
    expect(unread.bodyUsed).toBe(false);
    expect(other.status).toBe(204);
    expect(sink.vital).toHaveBeenCalledTimes(1);
  });

  it('counts by the address the Gateway adds, not by what the sender wrote', async () => {
    const { handle } = setup();

    const answered = await statuses(
      handle,
      times(11, (n) =>
        from(`${sender(n)}, 203.0.113.1`, JSON.stringify(error)),
      ),
    );

    expect(answered.at(-1)).toBe(429);
  });
});

describe('WEB-53 WEB-91 a report counts in the second it is recorded in', () => {
  it('WEB-91 holds one address to its limit however long its bodies take', async () => {
    const answered = await arrivingTogether(10, () =>
      slow(JSON.stringify(error)),
    );

    expect(answered).toEqual({ 204: 10, 429: 30 });
  });

  it('WEB-53 holds all senders to the shared limit however long their bodies take', async () => {
    const answered = await arrivingTogether(15, (second, index) =>
      slow(JSON.stringify(vital), sender(second * 15 + index)),
    );

    expect(answered).toEqual({ 204: 50, 429: 10 });
  });

  it('WEB-91 holds one address to its refusal limit however long its bodies take', async () => {
    const answered = await arrivingTogether(5, () => slow('{'));

    expect(answered).toEqual({ 400: 10, 429: 10 });
  });

  it('WEB-53 leaves the shared limit to others when one address is over its own', async () => {
    const { sink, handle } = setup();

    await statuses(
      handle,
      times(60, () => post(JSON.stringify(error))),
    );
    const others = await statuses(
      handle,
      times(41, (n) => from(sender(n), JSON.stringify(vital))),
    );

    expect(others).toEqual([...Array.from({ length: 40 }, () => 204), 429]);
    expect(sink.error).toHaveBeenCalledTimes(10);
  });
});

describe('WEB-92 the counted addresses are bounded', () => {
  it('lets senders beyond the address limit share one count', async () => {
    const { handle } = setup();

    await statuses(
      handle,
      times(1_000, (n) => from(sender(n), '{')),
    );
    await statuses(
      handle,
      times(10, (n) => from(sender(1_000 + n), '{')),
    );
    const shared = await handle(from(sender(2_000), '{'));
    const counted = await handle(from(sender(0), '{'));

    expect(shared.status).toBe(429);
    expect(counted.status).toBe(400);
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
