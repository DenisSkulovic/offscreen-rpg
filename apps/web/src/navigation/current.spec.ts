import { describe, expect, it } from 'vitest';
import { currentMark, type Place } from './current';

const stories: Place = { label: 'My stories', href: '/stories', section: true };
const newStory: Place = { label: 'New story', href: '/stories/new' };
const home: Place = { label: 'Home', href: '/home' };

describe('WEB-61 the mark of a header place', () => {
  it.each([
    ['the place itself', stories, '/stories', 'page'],
    ['a page inside its section', stories, '/stories/s1/history/3', 'true'],
    ['a place of its own below the section', newStory, '/stories/new', 'page'],
    ['that place, for the section', stories, '/stories/new', undefined],
    ['a page below that place', stories, '/stories/new/x', undefined],
    ['a path that only begins alike', stories, '/storiesque', undefined],
    ['a page below a place with no section', home, '/home/x', undefined],
  ] as const)('for %s', (_case, place, pathname, mark) => {
    expect(currentMark(pathname, place)).toBe(mark);
  });
});
