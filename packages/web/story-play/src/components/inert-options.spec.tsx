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

  // Not built: an option has no style yet.
  it.todo(
    'SPW-113 a past option has its tone, glow and sign, and cannot be pressed',
  );
});
