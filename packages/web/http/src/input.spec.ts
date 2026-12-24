import { describe, expect, it } from 'vitest';
import {
  pathsOutsideApi,
  unusableOrigins,
} from '../test/fixtures/refused-input';
import { headerValue, requireApiPath, resolveRequestUrl } from './input';

describe('the path', () => {
  it('WH-1 keeps a path inside /api/ unchanged', () => {
    for (const path of [
      '/api/stories/home',
      '/api/stories?cursor=a%2F..',
      '/api/a%2Fb',
      '/api/stories/./home',
    ]) {
      expect(requireApiPath(path)).toBe(path);
    }
  });

  it('WH-1 WH-5 refuses a path that leaves /api/ in either reading, with a TypeError', () => {
    for (const path of [
      ...pathsOutsideApi,
      '/api/a/%E0%A4%A',
      '/api/a%2F..%2F..%2F..%2Fb',
      '/api/a#x',
      '/api/%5C..',
      '/api/%00',
      '/api',
      '/other/stories',
      'api/stories',
    ]) {
      expect(() => requireApiPath(path), path).toThrow(TypeError);
    }
  });
});

describe('a header value', () => {
  it('WH-5 refuses an empty value and a control character', () => {
    expect(headerValue('owner-1')).toBe('owner-1');
    for (const value of ['', 'a\nb', 'q\r\n', 'a\u007f']) {
      expect(() => headerValue(value)).toThrow(TypeError);
    }
  });
});

describe('a server origin', () => {
  it('WH-7 joins an http or https origin and the path', () => {
    expect(resolveRequestUrl('http://api.test', '/api/a')).toBe(
      'http://api.test/api/a',
    );
    expect(resolveRequestUrl('https://api.test:8443/', '/api/a')).toBe(
      'https://api.test:8443/api/a',
    );
  });

  it('WH-7 refuses another scheme, user information, a path, a query or a fragment', () => {
    for (const origin of [
      ...unusableOrigins,
      'https://user@api.test',
      'https://:secret@api.test',
    ]) {
      expect(() => resolveRequestUrl(origin, '/api/a'), origin).toThrow(
        TypeError,
      );
    }
  });
});
