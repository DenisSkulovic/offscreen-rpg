import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ARCHIVE } from '../../test/fixtures/archive';
import { NotAvailable } from './not-available';

describe('not available', () => {
  it('LW-14 offers the latest passage and no retry', () => {
    render(<NotAvailable latestHref={ARCHIVE} />);
    expect(screen.getByText(/not available/i)).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Go to the latest passage' }),
    ).toHaveAttribute('href', ARCHIVE);
    expect(
      screen.queryByRole('button', { name: 'Try again' }),
    ).not.toBeInTheDocument();
  });

  it('LW-14 offers no latest passage when there is none', () => {
    render(<NotAvailable />);
    expect(screen.getByText(/not available/i)).toBeVisible();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
