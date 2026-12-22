import { cleanup, render, screen } from '@testing-library/react';
import { z } from 'zod';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Reports from './browser-reports';

type Page = (props: { error: Error; reset: () => void }) => React.ReactNode;
// Each test is a new document: the page load's decisions are held once per module.
let BrowserReports: typeof Reports.BrowserReports;
let sampleRate: number;
let pages: { error: Page; 'global-error': Page };

interface Vital {
  name: string;
  value: number;
}
const vitals: { report?: (metric: Vital) => void } = {};
vi.mock('next/web-vitals', () => ({
  useReportWebVitals: (report: (metric: Vital) => void) => {
    vitals.report = report;
  },
}));

const sendBeacon = vi.fn<(url: string, body: Blob) => boolean>(() => true);

async function sent() {
  return Promise.all(
    sendBeacon.mock.calls.map(async ([url, body]) => {
      expect(url).toBe('/browser-reports');
      expect(body.type).toBe('application/json');
      return z
        .record(z.string(), z.unknown())
        .parse(JSON.parse(await body.text()));
    }),
  );
}

// The first load compiles the pages; every test then evaluates them again as its new document.
await import('./browser-reports');
await import('../../app/error');
await import('../../app/global-error');
beforeEach(async () => {
  vi.resetModules();
  ({ BrowserReports, VITALS_SAMPLE_RATE: sampleRate } =
    await import('./browser-reports'));
  pages = {
    error: (await import('../../app/error')).default,
    'global-error': (await import('../../app/global-error')).default,
  };
  Object.defineProperty(navigator, 'sendBeacon', {
    value: sendBeacon,
    configurable: true,
  });
  window.history.replaceState(
    null,
    '',
    '/stories/4d0c3f5e-1111-4222-8333-944455556666?q=secret',
  );
});
afterEach(() => {
  cleanup();
  sendBeacon.mockClear();
});

describe('WEB-51 each page reports its Core Web Vitals and unhandled errors', () => {
  it('reports largest contentful paint, interaction to next paint and layout shift with the route template and value only', async () => {
    render(<BrowserReports />);
    for (const [name, value] of [
      ['LCP', 1800],
      ['INP', 120],
      ['CLS', 0.02],
      ['FCP', 900],
      ['TTFB', 300],
      ['FID', 10],
    ] as const) {
      vitals.report?.({ name, value });
    }
    expect(await sent()).toEqual([
      { type: 'vital', name: 'LCP', value: 1800, route: '/stories/[storyId]' },
      { type: 'vital', name: 'INP', value: 120, route: '/stories/[storyId]' },
      { type: 'vital', name: 'CLS', value: 0.02, route: '/stories/[storyId]' },
    ]);
  });

  it('reports an unhandled error and rejection with its class and a reference, never its message', async () => {
    render(<BrowserReports />);
    window.dispatchEvent(
      new ErrorEvent('error', {
        error: new TypeError('cannot read story 4d0c3f5e of undefined'),
        message: 'cannot read story 4d0c3f5e of undefined',
      }),
    );
    const rejection = Object.assign(new Event('unhandledrejection'), {
      reason: new RangeError('secret'),
    });
    window.dispatchEvent(rejection);
    const reports = await sent();
    expect(reports.map((report) => ({ ...report, reference: 'any' }))).toEqual([
      {
        type: 'error',
        errorClass: 'TypeError',
        reference: 'any',
        route: '/stories/[storyId]',
      },
      {
        type: 'error',
        errorClass: 'RangeError',
        reference: 'any',
        route: '/stories/[storyId]',
      },
    ]);
    for (const { reference } of reports) {
      expect(reference).toMatch(/^[0-9a-f]{16}$/);
    }
    expect(reports[0]?.reference).not.toBe(reports[1]?.reference);
    expect(JSON.stringify(reports)).not.toMatch(/secret|cannot|4d0c3f5e|q=/);
  });

  it('reports a class that is not an identifier, or a thrown non-error, as Error', async () => {
    render(<BrowserReports />);
    const odd = new Error('x');
    odd.name = 'user 4d0c3f5e failed';
    window.dispatchEvent(new ErrorEvent('error', { error: odd }));
    window.dispatchEvent(new ErrorEvent('error', { error: 'a string' }));
    expect((await sent()).map((report) => report.errorClass)).toEqual([
      'Error',
      'Error',
    ]);
  });

  it('reports nothing for a page that no route template names', () => {
    window.history.replaceState(null, '', '/no/such/page');
    render(<BrowserReports />);
    vitals.report?.({ name: 'LCP', value: 1800 });
    window.dispatchEvent(
      new ErrorEvent('error', { error: new TypeError('x') }),
    );
    expect(sendBeacon).not.toHaveBeenCalled();
  });
});

describe('WEB-51 vitals belong to the page load', () => {
  it('reports each vital once per document, even when observers are registered twice', async () => {
    render(<BrowserReports />);
    vitals.report?.({ name: 'LCP', value: 1800 });
    vitals.report?.({ name: 'LCP', value: 1800 });
    expect(await sent()).toHaveLength(1);
  });

  it('reports vitals under the route the page loaded at, and errors under the current route', async () => {
    render(<BrowserReports />);
    window.history.pushState(null, '', '/home');
    vitals.report?.({ name: 'CLS', value: 0.3 });
    window.dispatchEvent(
      new ErrorEvent('error', { error: new TypeError('x') }),
    );
    expect((await sent()).map((report) => report.route)).toEqual([
      '/stories/[storyId]',
      '/home',
    ]);
  });

  it('a page load outside the sample reports no vitals, but still its errors', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(sampleRate);
    render(<BrowserReports />);
    vitals.report?.({ name: 'LCP', value: 1800 });
    window.dispatchEvent(
      new ErrorEvent('error', { error: new TypeError('x') }),
    );
    expect((await sent()).map((report) => report.type)).toEqual(['error']);
  });
});

describe('WEB-28 a failure in the browser shows the reference its report records', () => {
  it.each([
    ['the error page', 'error'],
    ['the global error page', 'global-error'],
  ] as const)(
    '%s reports the failure once and shows its reference',
    async (...[, name]) => {
      const Page = pages[name];
      const { rerender } = render(
        <Page
          error={new TypeError('private detail')}
          reset={() => undefined}
        />,
      );
      rerender(
        <Page
          error={new TypeError('private detail')}
          reset={() => undefined}
        />,
      );
      const [report] = await sent();
      expect(sendBeacon).toHaveBeenCalledTimes(1);
      expect(report).toMatchObject({
        type: 'error',
        errorClass: 'TypeError',
        route: '/stories/[storyId]',
      });
      expect(
        screen.getByText(`Reference: ${String(report?.reference)}`),
      ).toBeInTheDocument();
      expect(document.body.textContent).not.toContain('private detail');
    },
  );

  it('a failure on the server shows its digest and sends no report: the server recorded it', () => {
    const error = Object.assign(new Error('server detail'), {
      digest: '2338947421',
    });
    const RootError = pages.error;
    render(<RootError error={error} reset={() => undefined} />);
    expect(screen.getByText('Reference: 2338947421')).toBeInTheDocument();
    expect(sendBeacon).not.toHaveBeenCalled();
  });
});
