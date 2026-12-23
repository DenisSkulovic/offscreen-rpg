import { beforeEach, describe, expect, it } from 'vitest';
import {
  openStoryPage,
  sendBeacon,
  sentReports,
} from '../../test/fixtures/beacon';
import { newReference, reportError, sendReport } from './send-report';

beforeEach(() => {
  openStoryPage();
});

describe('WEB-51 one report sent to the report endpoint', () => {
  it('is a JSON beacon to /browser-reports holding the report and the route template', async () => {
    sendReport({ type: 'vital', name: 'LCP', value: 1800 }, '/home');
    expect(await sentReports()).toEqual([
      { type: 'vital', name: 'LCP', value: 1800, route: '/home' },
    ]);
  });

  it('is not sent for a page that no route template names', () => {
    sendReport({ type: 'vital', name: 'LCP', value: 1800 }, undefined);
    expect(sendBeacon).not.toHaveBeenCalled();
  });
});

describe('WEB-51 WEB-47 an error reduced to its class and a reference', () => {
  it('is sent under the current route, with the given reference and never its message', async () => {
    reportError(new TypeError('secret'), '0123456789abcdef');
    expect(await sentReports()).toEqual([
      {
        type: 'error',
        errorClass: 'TypeError',
        reference: '0123456789abcdef',
        route: '/stories/[storyId]',
      },
    ]);
  });

  it('reports a class that is not an identifier, or a thrown non-error, as Error', async () => {
    const odd = new Error('x');
    odd.name = 'user 4d0c3f5e failed';
    reportError(odd);
    reportError('a string');
    expect((await sentReports()).map((report) => report.errorClass)).toEqual([
      'Error',
      'Error',
    ]);
  });

  it('is given a new reference of 16 hexadecimal digits each time', () => {
    const first = newReference();
    expect(first).toMatch(/^[0-9a-f]{16}$/);
    expect(newReference()).not.toBe(first);
  });
});
