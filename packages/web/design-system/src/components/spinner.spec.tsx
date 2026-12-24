import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Spinner } from './spinner';

describe('Spinner semantics', () => {
  it('DS-28 hides an unnamed spinner from assistive technology', () => {
    const { container } = render(<Spinner />);
    const svg = container.querySelector('[data-slot="spinner"]');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).not.toHaveAttribute('role');
    expect(svg).not.toHaveAttribute('aria-label');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('DS-28 exposes a caller-named spinner as a status', () => {
    render(<Spinner aria-label="Loading ledger" />);
    expect(
      screen.getByRole('status', { name: 'Loading ledger' }),
    ).toBeInTheDocument();
  });
});
