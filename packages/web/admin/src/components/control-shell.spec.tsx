import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ControlShell } from './control-shell';

describe('ControlShell', () => {
  it('ADW-27 names Control and its environment and links home', () => {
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
});
