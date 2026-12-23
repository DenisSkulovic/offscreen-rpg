import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Badge } from './badge';

describe('Badge', () => {
  it('DS-26 carries status in text', () => {
    render(<Badge variant="destructive">Validation failed</Badge>);
    expect(screen.getByText('Validation failed')).toBeVisible();
    expect(screen.getByText('Validation failed')).toHaveAttribute(
      'data-slot',
      'badge',
    );
  });
});
