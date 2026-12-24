import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  openStoryPage,
  sendBeacon,
  sentReports,
} from '../../test/fixtures/beacon';
import { VITALS_SAMPLE_RATE } from './browser-reports';
import type * as Reports from './browser-reports';

// Each test is a new document: the page load's decisions are held once per module.
let BrowserReports: typeof Reports.BrowserReports;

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

beforeEach(async () => {
  vi.resetModules();
  ({ BrowserReports } = await import('./browser-reports'));
  openStoryPage();
});

describe('WEB-51 each page reports its Core Web Vitals', () => {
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
    expect(await sentReports()).toEqual([
      { type: 'vital', name: 'LCP', value: 1800, route: '/stories/[storyId]' },
      { type: 'vital', name: 'INP', value: 120, route: '/stories/[storyId]' },
      { type: 'vital', name: 'CLS', value: 0.02, route: '/stories/[storyId]' },
    ]);
  });

  it('reports nothing for a page that no route template names', () => {
    window.history.replaceState(null, '', '/no/such/page');
    render(<BrowserReports />);
    vitals.report?.({ name: 'LCP', value: 1800 });
    expect(sendBeacon).not.toHaveBeenCalled();
  });
});

describe('WEB-51 vitals belong to the page load', () => {
  it('reports each vital once per document, even when observers are registered twice', async () => {
    render(<BrowserReports />);
    vitals.report?.({ name: 'LCP', value: 1800 });
    vitals.report?.({ name: 'LCP', value: 1800 });
    expect(await sentReports()).toHaveLength(1);
  });

  it('reports vitals under the route the page loaded at', async () => {
    render(<BrowserReports />);
    window.history.pushState(null, '', '/home');
    vitals.report?.({ name: 'CLS', value: 0.3 });
    expect((await sentReports()).map((report) => report.route)).toEqual([
      '/stories/[storyId]',
    ]);
  });

  it('a page load outside the sample reports no vitals', () => {
    vi.spyOn(Math, 'random').mockReturnValue(VITALS_SAMPLE_RATE);
    render(<BrowserReports />);
    vitals.report?.({ name: 'LCP', value: 1800 });
    expect(sendBeacon).not.toHaveBeenCalled();
  });
});
