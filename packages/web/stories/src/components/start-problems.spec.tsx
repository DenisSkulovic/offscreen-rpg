import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { StartOutcome } from '../start.types';
import { StartProblems } from './start-problems';

const show = (outcome: StartOutcome | null, unreadable = false) => {
  render(<StartProblems outcome={outcome} unreadable={unreadable} />);
  return screen.getByRole('alert');
};

describe('StartProblems', () => {
  it.each([
    [
      'STW-34 a changed maximum',
      { refused: 'maximum_changed', maximum: '2000000' },
      'Something changed, so nothing was started.',
    ],
    [
      'STW-14 writing that is paused',
      { refused: 'writing_paused' },
      'Writing is paused for now.',
    ],
    [
      'STW-21 a refusal without its own words',
      { refused: 'not_offered' },
      'This could not be started. Nothing was started.',
    ],
    [
      'STW-17 a record the browser cannot keep',
      'storage_unavailable',
      'cannot keep a record',
    ],
    [
      'STW-25 a start the server has no record of',
      'not_found',
      'no record of that start yet',
    ],
  ] as const)('STW-30 alerts %s', (...[, outcome, words]) => {
    const alert = show(outcome);
    expect(alert).toHaveTextContent(words);
    expect(alert).not.toHaveTextContent(/\$|not started|never started/);
  });

  it('STW-18 says that an unreadable record stops this tab from sending', () => {
    expect(show(null, true)).toHaveTextContent('cannot read its record');
  });

  it('STW-30 keeps the alert region empty when there is nothing to say', () => {
    expect(show('unknown')).toBeEmptyDOMElement();
  });

  it.todo(
    'STW-14 each pre-admission refusal reason is named, distinct from failure',
  );
});
