// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { requestedPath } from './requested-path';

const asked = (url: string) => requestedPath(new URL(url, 'http://web.test'));

describe('WEB-57 the path and query the browser asked for', () => {
  it('keeps the path and its query', () => {
    expect(asked('/stories/s1?view=journal&page=2')).toBe(
      '/stories/s1?view=journal&page=2',
    );
  });

  it("drops the framework's client-navigation parameter and keeps the rest", () => {
    expect(asked('/stories/s1?view=journal&_rsc=1a2b')).toBe(
      '/stories/s1?view=journal',
    );
  });

  it('is the bare path when nothing else remains', () => {
    expect(asked('/stories?_rsc=1a2b')).toBe('/stories');
  });
});
