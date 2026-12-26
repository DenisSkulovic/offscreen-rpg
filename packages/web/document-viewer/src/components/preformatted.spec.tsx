import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Preformatted } from './preformatted';

describe('preformatted block', () => {
  it('DV-17 keeps its content in one block that the keyboard can reach', () => {
    render(<Preformatted>{'a  long\n  line'}</Preformatted>);
    const block = screen.getByText(/long/);
    expect(block.tagName).toBe('PRE');
    expect(block.textContent).toBe('a  long\n  line');
    expect(block).toHaveAttribute('tabindex', '0');
  });
});
