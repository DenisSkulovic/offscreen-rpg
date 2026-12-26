import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ControlLoading } from './control-loading';

describe('ControlLoading', () => {
  it('ADW-9 ADW-68 ADW-69 says that Control is loading, under the heading of the page', () => {
    render(<ControlLoading />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading Control');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Offscreen Control' }),
    ).toBeVisible();
  });
});
