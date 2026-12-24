import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  openStoryPage,
  sendBeacon,
  sentReports,
} from '../../test/fixtures/beacon';
import { reportUnhandledErrors } from './unhandled-errors';

const fail = (error: unknown) =>
  window.dispatchEvent(Object.assign(new Event('error'), { error }));

describe('WEB-51 every unhandled error is reported from the call on', () => {
  beforeAll(reportUnhandledErrors);
  beforeEach(openStoryPage);

  it('reports an unhandled error and rejection with its class and a reference, never its message', async () => {
    fail(new TypeError('cannot read story 4d0c3f5e of undefined'));
    window.dispatchEvent(
      Object.assign(new Event('unhandledrejection'), {
        reason: new RangeError('secret'),
      }),
    );
    const reports = await sentReports();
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

  it('reports an error under the route where it happened', async () => {
    window.history.pushState(null, '', '/home');
    fail(new TypeError('x'));
    expect((await sentReports()).map((report) => report.route)).toEqual([
      '/home',
    ]);
  });

  it('reports nothing for a page that no route template names', () => {
    window.history.replaceState(null, '', '/no/such/page');
    fail(new TypeError('x'));
    expect(sendBeacon).not.toHaveBeenCalled();
  });
});
