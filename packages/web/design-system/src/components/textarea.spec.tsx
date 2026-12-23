import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { focusOutline } from '../../test/fixtures/focus-outline';
import { Textarea } from './textarea';

describe('Standalone keyboard focus outline', () => {
  it('DS-22 keeps the focus outline under an ordinary className', () => {
    render(<Textarea aria-label="Notes" className="string-mark" />);
    const targets = [[screen.getByLabelText('Notes'), 'string-mark']] as const;
    for (const [target, mark] of targets) {
      expect(target).toHaveClass(mark, ...focusOutline);
      expect(target).not.toHaveClass('outline-none');
    }
  });
});
