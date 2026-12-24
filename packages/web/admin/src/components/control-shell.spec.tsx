import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  ControlLoading,
  ControlShell,
  ControlUnavailable,
} from './control-shell';

describe('Control shell screens', () => {
  it('ADW-2 the unavailable screen says Control is unavailable and shows no account', () => {
    render(<ControlUnavailable />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Control is unavailable right now. Reload to try again.',
    );
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('ADW-27 the shell names Control and its environment and links home', () => {
    render(
      <ControlShell environment="dev">
        <p>content</p>
      </ControlShell>,
    );
    expect(
      screen.getByRole('link', { name: 'Offscreen Control' }),
    ).toHaveAttribute('href', '/control');
    expect(
      screen.getByText(/Local development only · dev/),
    ).toBeInTheDocument();
    expect(screen.getByText('content')).toBeInTheDocument();
  });

  it('ADW-9 ADW-27 the admission check announces that Control is loading', () => {
    render(<ControlLoading />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading Control');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Offscreen Control' }),
    ).toBeVisible();
  });
});
