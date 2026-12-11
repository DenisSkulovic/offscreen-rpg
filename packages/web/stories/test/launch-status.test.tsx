import { describe, expect, it } from 'vitest';
import { statusLabel } from '../src/components/launch-status';
import { id } from './msw';

const base = {
  launchId: id(9),
  storyId: id(3),
  foundationReady: false,
  firstPublicationId: null,
  updatedAt: '2030-01-01T00:00:00.000Z',
  actions: { checkStatus: true },
} as const;

describe('statusLabel', () => {
  it('STW-22 does not claim foundations ready while initialization is held', () => {
    const label = statusLabel({
      ...base,
      phase: 'held',
      foundationReady: false,
    });
    expect(label).toBe("Establishing the story's foundations is on hold.");
    expect(label).not.toMatch(/Foundations ready/);
  });

  it('STW-22 describes held state after foundations are published', () => {
    expect(statusLabel({ ...base, phase: 'held', foundationReady: true })).toBe(
      'Foundations ready. Opening has not started.',
    );
  });
});
