import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  Progress,
  ProgressIndicator,
  ProgressLabel,
  ProgressTrack,
  ProgressValue,
} from './progress';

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

describe('Progress function className', () => {
  it('DS-34 applies a function className on the root and on every part', () => {
    render(
      <Progress value={60} aria-label="Root" className={() => 'root-mark'}>
        <ProgressTrack className={() => 'track-mark'}>
          <ProgressIndicator className={() => 'indicator-mark'} />
        </ProgressTrack>
        <ProgressLabel className={() => 'label-mark'}>Export</ProgressLabel>
        <ProgressValue className={() => 'value-mark'} />
      </Progress>,
    );
    expect(screen.getByRole('progressbar')).toHaveClass('root-mark', 'flex');
    for (const [mark, slot] of [
      ['track-mark', 'progress-track'],
      ['indicator-mark', 'progress-indicator'],
      ['label-mark', 'progress-label'],
      ['value-mark', 'progress-value'],
    ] as const) {
      expect(document.querySelector(`.${mark}`), mark).toHaveAttribute(
        'data-slot',
        slot,
      );
    }
  });
});
