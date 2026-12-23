import { describe, expect, it } from 'vitest';
import { ARCHIVE, KEPT, STORY, V1 } from '../test/fixtures/archive';
import {
  archiveHref,
  readArchiveAddress,
  showSelection,
  storyHref,
} from './address';

const read = (query: string) => readArchiveAddress(new URLSearchParams(query));

describe('archive address', () => {
  it('LW-2 an empty address asks for the latest passage', () => {
    expect(read('')).toEqual({ kind: 'latest' });
    expect(read('passage=')).toEqual({ kind: 'latest' });
  });

  it.each([0, 1, 999_999_999])('LW-4 LW-7 names passage %s', (passage) => {
    expect(read(`passage=${String(passage)}`)).toEqual({
      kind: 'passage',
      passage,
    });
  });

  it('LW-7 names the open document and version', () => {
    expect(read(`passage=2&document=${KEPT}&version=${V1}`)).toEqual({
      kind: 'passage',
      passage: 2,
      open: { documentId: KEPT, versionId: V1 },
    });
  });

  it.each([
    'passage=-1',
    'passage=01',
    'passage=1.5',
    'passage=1e3',
    'passage=0x10',
    'passage=%201',
    'passage=1000000000',
    'passage=latest',
    `document=${KEPT}&version=${V1}`,
    `document=${KEPT}`,
    `version=${V1}`,
    `passage=2&document=${KEPT}`,
    `passage=2&version=${V1}`,
    `passage=2&document=${KEPT}&version=`,
  ])('LW-14 %s is not valid', (query) => {
    expect(read(query)).toEqual({ kind: 'invalid' });
  });

  it('LW-7 builds an address that reads back as the selection', () => {
    const open = { documentId: 'a b&c=d', versionId: '#?/' };
    const [path, query] = archiveHref(STORY, { passage: 0, open }).split('?');
    expect(path).toBe(ARCHIVE);
    expect(read(query ?? '')).toEqual({ kind: 'passage', passage: 0, open });
  });

  it('LW-7 LW-9 keeps a story id from leaving its path segment', () => {
    expect(storyHref('a/../b?c')).toBe('/stories/a%2F..%2Fb%3Fc');
    expect(archiveHref('a/b')).toBe('/stories/a%2Fb/archive');
  });

  it('LW-8 a new selection is a new history entry', () => {
    const entries = window.history.length;
    showSelection(`${ARCHIVE}?passage=1`);
    expect(window.history.length).toBe(entries + 1);
    expect(window.location.search).toBe('?passage=1');
  });
});
