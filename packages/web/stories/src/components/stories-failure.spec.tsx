import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { catalogueRead } from '../../test/fixtures/api';
import { StoriesFailure } from './stories-failure';

describe('StoriesFailure', () => {
  it('STW-5 STW-8 STW-30 alerts that the stories could not be read, not that there are none, and reads again on request', async () => {
    const list = catalogueRead(undefined, true);
    render(<StoriesFailure list={list} stale={false} />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Your stories could not be loaded.');
    expect(alert).toHaveTextContent('does not mean you have none');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(list.refetch).toHaveBeenCalledTimes(1);
  });

  it('STW-5 says of stories read before that they may be out of date', () => {
    render(<StoriesFailure list={catalogueRead({}, true)} stale />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      /could not be refreshed.*may be out of date/,
    );
  });
});
