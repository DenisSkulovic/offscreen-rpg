import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { id } from '../../test/fixtures/api';
import { UnconfirmedStart } from './unconfirmed-start';

it('STW-3 STW-84 tells that the start is not confirmed and leads to its status', () => {
  render(<UnconfirmedStart clientKey={id(7)} />);
  expect(screen.getByText(/is not confirmed yet/)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Check status' })).toHaveAttribute(
    'href',
    `/stories/starts/${id(7)}`,
  );
});
