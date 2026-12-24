import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { catalogueRead } from '../../test/fixtures/api';
import { StoriesUnread } from './stories-unread';

it('STW-1 STW-5 STW-8 is loading until the read fails, which does not mean that there are no stories', () => {
  const view = render(<StoriesUnread list={catalogueRead(undefined, false)} />);
  expect(screen.getByRole('status')).toBeVisible();
  view.rerender(<StoriesUnread list={catalogueRead(undefined, true)} />);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent(
    /could not be loaded.*does not mean you have none/,
  );
});
