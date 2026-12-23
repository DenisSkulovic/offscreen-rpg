import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { click } from '../../test/fixtures/render';
import { ReadFailed } from './read-state';

describe('ReadFailed', () => {
  it('SWB-16 is an alert that says what failed and offers a retry', async () => {
    const onRetry = vi.fn();
    render(<ReadFailed onRetry={onRetry}>Steps could not be read.</ReadFailed>);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Steps could not be read.',
    );
    await click('Try again');
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
