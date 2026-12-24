import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLeaveWarning } from '@offscreen/design-system';
import { type ComponentProps, createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { PlaceLink } from './place-link';

const pathname = vi.hoisted(() => ({ current: '/home' }));
vi.mock('next/navigation', () => ({ usePathname: () => pathname.current }));
const stay = vi.fn();
// Outside Next's build, the real one needs a router above it.
vi.mock('next/link', () => ({
  default: ({
    onNavigate,
    ...props
  }: ComponentProps<'a'> & {
    onNavigate?: (event: Pick<Event, 'preventDefault'>) => void;
  }) =>
    createElement('a', {
      ...props,
      onClick: (event) => {
        event.preventDefault();
        onNavigate?.({ preventDefault: stay });
      },
    }),
}));

function Held() {
  useLeaveWarning('Leave the text?');
  return null;
}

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

  it.each([
    { at: '/stories/new', asked: 1 },
    { at: '/stories/s1', asked: 1 },
    { at: '/stories', asked: 0 },
  ])(
    'WEB-72 on $at, where something would be lost, the link asks $asked times',
    async ({ at, asked }) => {
      pathname.current = at;
      const confirm = vi.fn(() => false);
      vi.stubGlobal('confirm', confirm);
      stay.mockClear();
      render(
        <>
          <Held />
          <PlaceLink place={place} />
        </>,
      );
      await userEvent.click(screen.getByRole('link', { name: 'My stories' }));
      expect(confirm).toHaveBeenCalledTimes(asked);
      expect(stay).toHaveBeenCalledTimes(asked);
    },
  );
});
