import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ControlUnavailable } from './control-unavailable';

describe('ControlUnavailable', () => {
  it('ADW-2 ADW-69 says Control is unavailable and shows no account', () => {
    render(<ControlUnavailable />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Control is unavailable right now. Reload to try again.',
    );
    expect(
      screen.getByRole('heading', { level: 1, name: 'Offscreen Control' }),
    ).toBeVisible();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
