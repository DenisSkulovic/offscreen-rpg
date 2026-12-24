import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Skeleton } from './skeleton';

describe('Skeleton semantics', () => {
  it('DS-28 keeps Skeleton inert', () => {
    const { container } = render(<Skeleton className="h-4 w-24" />);
    const node = container.querySelector('[data-slot="skeleton"]');
    expect(node).not.toHaveAttribute('role');
    expect(node).not.toHaveAttribute('aria-label');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
