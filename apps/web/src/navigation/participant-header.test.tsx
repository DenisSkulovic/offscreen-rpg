import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ParticipantHeader } from './participant-header';

const pathname = vi.hoisted(() => ({ current: '/home' }));
vi.mock('next/navigation', () => ({ usePathname: () => pathname.current }));

function marks(at: string): Record<string, string | null> {
  pathname.current = at;
  render(<ParticipantHeader />);
  const nav = screen.getByRole('navigation', { name: 'Primary' });
  const result: Record<string, string | null> = {};
  for (const link of within(nav).getAllByRole('link')) {
    result[link.textContent] = link.getAttribute('aria-current');
  }
  cleanup();
  return result;
}

describe('participant header', () => {
  afterEach(cleanup);

  it('WEB-60 a header holds the Primary navigation with the participant places and nothing personal', () => {
    render(<ParticipantHeader />);
    const header = screen.getByRole('banner');
    const nav = within(header).getByRole('navigation', { name: 'Primary' });
    const links = within(nav)
      .getAllByRole('link')
      .map((link) => [link.textContent, link.getAttribute('href')]);
    expect(links).toEqual([
      ['Storyhand', '/home'],
      ['Home', '/home'],
      ['My stories', '/stories'],
      ['New story', '/stories/new'],
      ['Account', '/account'],
    ]);
    expect(header.querySelector('a[href^="/control"]')).toBeNull();
  });

  it('WEB-60 the links wrap and keep a 44 px touch target', () => {
    render(<ParticipantHeader />);
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    expect(nav.querySelector('ul')?.className).toContain('flex-wrap');
    for (const link of within(nav).getAllByRole('link')) {
      expect(link.className).toContain('min-h-11');
    }
  });

  it('WEB-61 marks the current page, and the section a page lies in, and nothing else', () => {
    expect(marks('/home')).toEqual({
      Storyhand: null,
      Home: 'page',
      'My stories': null,
      'New story': null,
      Account: null,
    });
    expect(marks('/stories')['My stories']).toBe('page');
    expect(marks('/stories/s1/history/3')).toMatchObject({
      'My stories': 'true',
      'New story': null,
    });
    expect(marks('/stories/new')).toMatchObject({
      'My stories': null,
      'New story': 'page',
    });
    expect(marks('/account/billing')).toMatchObject({ Account: 'true' });
    expect(marks('/storiesque')['My stories']).toBeNull();
  });
});
