import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Alert, AlertDescription, AlertTitle } from './alert';

describe('Alert', () => {
  it('DS-26 uses the caller-provided live role', () => {
    render(
      <Alert role="status" aria-live="polite">
        <AlertTitle>Saved</AlertTitle>
        <AlertDescription>Your draft was stored.</AlertDescription>
      </Alert>,
    );
    const live = screen.getByRole('status');
    expect(live).toHaveAttribute('aria-live', 'polite');
    expect(live).toHaveAttribute('data-slot', 'alert');
    expect(live).toHaveTextContent('Saved');
    expect(live).toHaveTextContent('Your draft was stored.');
  });
});
