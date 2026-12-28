import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Preformatted } from './preformatted';

describe('preformatted block', () => {
  it('DV-17 keeps its content, spaces included, in one block that wraps and needs no stop for Tab', () => {
    render(<Preformatted>{'a  long\n  line'}</Preformatted>);
    const block = screen.getByText(/long/);
    expect(block.tagName).toBe('PRE');
    expect(block.textContent).toBe('a  long\n  line');
    expect(block).toHaveClass('whitespace-pre-wrap');
    expect(block).not.toHaveAttribute('tabindex');
  });
});
