import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Progress, ProgressLabel, ProgressValue } from './progress';

describe('Progress', () => {
  it('DS-28 names determinate progress with label and value parts', () => {
    render(
      <Progress value={60}>
        <ProgressLabel>Export</ProgressLabel>
        <ProgressValue />
      </Progress>,
    );
    expect(screen.getByText('Export')).toHaveAttribute(
      'data-slot',
      'progress-label',
    );
    const root = screen.getByRole('progressbar');
    expect(root).toHaveAttribute('data-slot', 'progress');
    expect(screen.getByText('60%')).toHaveAttribute(
      'data-slot',
      'progress-value',
    );
  });

  it('DS-28 exposes indeterminate progress without a percentage', () => {
    render(
      <Progress value={null} aria-label="Busy">
        <ProgressLabel>Busy</ProgressLabel>
      </Progress>,
    );
    const bar = screen.getByRole('progressbar', { name: 'Busy' });
    expect(bar).toHaveAttribute('data-slot', 'progress');
    expect(screen.queryByText(/\d+%/)).not.toBeInTheDocument();
  });
});
