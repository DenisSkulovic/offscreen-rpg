import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Card, CardContent, CardHeader } from './card';

describe('Card', () => {
  it('renders children and data slots', () => {
    render(
      <Card data-testid="card">
        <CardHeader>Head</CardHeader>
        <CardContent>Body</CardContent>
      </Card>,
    );
    expect(screen.getByTestId('card')).toHaveAttribute('data-slot', 'card');
    expect(screen.getByText('Head')).toHaveAttribute(
      'data-slot',
      'card-header',
    );
    expect(screen.getByText('Body')).toHaveAttribute(
      'data-slot',
      'card-content',
    );
  });
});
