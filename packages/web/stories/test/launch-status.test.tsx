import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LaunchStatus } from '../src/components/launch-status';
import { id } from './msw';

const base = {
  launchId: id(9),
  storyId: id(3),
  foundationReady: false,
  firstPublicationId: null,
  updatedAt: '2030-01-01T00:00:00.000Z',
  actions: { checkStatus: true },
} as const;

describe('LaunchStatus', () => {
  it('STW-22 does not claim foundations ready while initialization is held', () => {
    render(
      <LaunchStatus
        view={{
          ...base,
          phase: 'held',
          foundationReady: false,
        }}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      "Establishing the story's foundations is on hold.",
    );
    expect(screen.getByRole('status')).not.toHaveTextContent(
      /Foundations ready/,
    );
  });

  it('STW-22 describes held state after foundations are published', () => {
    render(
      <LaunchStatus
        view={{
          ...base,
          phase: 'held',
          foundationReady: true,
        }}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Foundations ready. Opening has not started.',
    );
  });
});
