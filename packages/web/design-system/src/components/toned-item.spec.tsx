import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TonedItem } from './toned-item';

describe('TonedItem', () => {
  it('DS-73 shows a text with no role, focus or control of its own', () => {
    render(
      <TonedItem tone="teal" glow sign="travel">
        Take the coast road
      </TonedItem>,
    );
    const item = screen.getByText('Take the coast road').parentElement;
    expect(item).toHaveAttribute('data-tone', 'teal');
    expect(item).toHaveAttribute('data-glow');
    expect(item).not.toHaveAttribute('role');
    expect(item).not.toHaveAttribute('tabindex');
    expect(item?.querySelector('button, a')).toBeNull();
    expect(item?.firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });

  it('DS-72 takes no tone unless asked for', () => {
    render(<TonedItem>Wait</TonedItem>);
    expect(screen.getByText('Wait').parentElement).not.toHaveAttribute(
      'data-tone',
    );
  });
});
