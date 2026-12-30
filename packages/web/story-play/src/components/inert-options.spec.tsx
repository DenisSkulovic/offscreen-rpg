import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { InertOptions } from './inert-options';

describe('InertOptions', () => {
  it('SPW-29 SPW-51 lists each option with its risk, and nothing to press', () => {
    render(
      <InertOptions
        options={[{ label: 'Wait', risk: 'cold' }, { label: 'Go' }]}
      />,
    );
    expect(screen.getByText('Wait (cold)')).toHaveAttribute('dir', 'auto');
    expect(screen.getByText('Go')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('SPW-113 SPW-115 a past option has its tone, glow and sign, and cannot be pressed', () => {
    render(
      <InertOptions
        options={[
          {
            label: 'Wade in',
            risk: 'cold',
            style: { tone: 'teal', glow: true, symbol: 'travel' },
          },
          {
            label: 'Wait',
            style: { tone: 'plain', glow: false, symbol: 'none' },
          },
        ]}
      />,
    );
    const [wade, wait] = screen.getAllByRole('listitem');
    const toned = wade?.querySelector('[data-slot="toned-item"]');
    expect(toned).toHaveAttribute('data-tone', 'teal');
    expect(toned).toHaveAttribute('data-glow');
    expect(toned).toHaveTextContent(/^Wade in \(cold\)$/);
    expect(wade?.querySelector('[data-slot="sign"]')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
    expect(wade).toHaveAttribute('dir', 'auto');
    expect(wait?.children).toHaveLength(0);
    expect(wait).toHaveTextContent(/^Wait$/);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
