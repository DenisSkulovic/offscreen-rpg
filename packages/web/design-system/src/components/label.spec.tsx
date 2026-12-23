import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Input } from './input';
import { Label } from './label';

describe('Labelled input', () => {
  it('DS-33 associates Label with Input through htmlFor', () => {
    render(
      <>
        <Label htmlFor="core-name">Name</Label>
        <Input id="core-name" />
      </>,
    );
    expect(screen.getByLabelText('Name')).toHaveAttribute('id', 'core-name');
    expect(screen.getByLabelText('Name')).toHaveAttribute('data-slot', 'input');
  });
});
