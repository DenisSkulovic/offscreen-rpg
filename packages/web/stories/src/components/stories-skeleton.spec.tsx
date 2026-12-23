import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StoriesSkeleton } from './stories-skeleton';

describe('StoriesSkeleton', () => {
  it('STW-1 STW-30 announces politely that the stories are loading', () => {
    render(<StoriesSkeleton />);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Loading your stories',
    );
  });
});
