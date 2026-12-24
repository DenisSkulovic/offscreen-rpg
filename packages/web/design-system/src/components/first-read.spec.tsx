import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { FirstRead } from './first-read';

const onRetry = vi.fn(() => Promise.resolve());
const region = (state: { failed: boolean; retrying: boolean }, key = 'a') => (
  <StrictMode>
    <FirstRead
      key={key}
      title="The story could not be loaded."
      onRetry={onRetry}
      {...state}
    >
      <p>Loading</p>
    </FirstRead>
  </StrictMode>
);
const reading = { failed: false, retrying: true };

describe('FirstRead', () => {
  it('DS-54 shows loading, then the failure, whose button keeps the focus while the read starts over', async () => {
    const view = render(region(reading));
    expect(screen.getByText('Loading')).toBeVisible();
    view.rerender(region({ failed: true, retrying: false }));
    expect(screen.queryByText('Loading')).not.toBeInTheDocument();
    const again = screen.getByRole('button', { name: 'Try again' });
    await userEvent.click(again);
    expect(onRetry).toHaveBeenCalledTimes(1);
    view.rerender(region(reading));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The story could not be loaded.',
    );
    expect(again).toHaveFocus();
    expect(again).toHaveAttribute('aria-disabled', 'true');
  });

  it('DS-54 another subject starts at loading', () => {
    const view = render(region({ failed: true, retrying: false }));
    view.rerender(region(reading, 'b'));
    expect(screen.getByText('Loading')).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
