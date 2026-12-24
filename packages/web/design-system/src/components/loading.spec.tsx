import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Loading } from './loading';
import { Skeleton } from './skeleton';

describe('Loading', () => {
  it('DS-49 is a status whose text is the label, around the skeleton', () => {
    render(
      <Loading label="Loading your stories" className="w-64">
        <Skeleton data-testid="skeleton" />
      </Loading>,
    );
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent(/^Loading your stories$/);
    expect(status).toHaveClass('w-64');
    expect(status).toContainElement(screen.getByTestId('skeleton'));
    expect(screen.getByText('Loading your stories')).toHaveClass('sr-only');
  });
});
