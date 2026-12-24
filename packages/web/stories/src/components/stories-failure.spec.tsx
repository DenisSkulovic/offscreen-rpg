import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { catalogueRead } from '../../test/fixtures/api';
import { StoriesFailure } from './stories-failure';

it('STW-5 STW-30 alerts that the stories read before may be out of date, and reads again on request', async () => {
  const list = catalogueRead({}, true);
  render(<StoriesFailure list={list} />);
  expect(screen.getByRole('alert')).toHaveTextContent(
    /could not be refreshed.*may be out of date/,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(list.refetch).toHaveBeenCalledTimes(1);
});
