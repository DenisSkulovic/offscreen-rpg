import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DeveloperOptions } from './developer-options';

describe('DeveloperOptions', () => {
  it('STW-48 says that a ticked scripted run is not live', () => {
    render(
      <DeveloperOptions
        inspect={null}
        scripted={{ checked: true, set: vi.fn() }}
      />,
    );
    expect(screen.getByText(/not a live provider/)).toBeInTheDocument();
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
  });
});
