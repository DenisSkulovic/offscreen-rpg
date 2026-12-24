import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PlaceLink } from './place-link';

const pathname = vi.hoisted(() => ({ current: '/home' }));
vi.mock('next/navigation', () => ({ usePathname: () => pathname.current }));

const place = { label: 'My stories', href: '/stories', section: true };

describe('header link', () => {
  it.each([
    ['/stories', 'page'],
    ['/stories/s1', 'true'],
    ['/home', null],
  ])(
    "WEB-61 on %s the link is marked %s from the browser's current path",
    (at, mark) => {
      pathname.current = at;
      render(<PlaceLink place={place} />);
      const link = screen.getByRole('link', { name: 'My stories' });
      expect(link).toHaveAttribute('href', '/stories');
      if (mark === null) {
        expect(link).not.toHaveAttribute('aria-current');
      } else {
        expect(link).toHaveAttribute('aria-current', mark);
      }
    },
  );
});
