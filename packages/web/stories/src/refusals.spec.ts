import { ApiError } from '@offscreen/web-http';
import { describe, expect, it } from 'vitest';
import {
  isStartRefusal,
  offerProblem,
  refusedOutcome,
  retryProblem,
  startProblem,
} from './refusals';
import type { StartOutcome } from './start.types';

describe('which failures prove that nothing was started', () => {
  it.each([
    ['invalid_request', 400],
    ['allowance_used_up', 402],
    ['not_found', 404],
    ['not_retryable', 409],
    ['profile_unavailable', 422],
    ['mode_unavailable', 422],
    ['inspection_unavailable', 422],
    ['not_offered', 422],
    ['already_chosen', 409],
    ['out_of_date', 409],
    ['writing_unavailable', 503],
    ['writing_paused', 503],
  ])('STW-21 %s at %i was refused before admission', (code, status) => {
    expect(isStartRefusal(new ApiError(status, code), false)).toBe(true);
  });

  it.each([
    [
      'a published code at another status',
      new ApiError(500, 'allowance_used_up'),
    ],
    ['a start that may exist', new ApiError(409, 'start_conflict')],
    ['a server failure', new ApiError(500, 'internal_error')],
    ['a lost answer', new ApiError(0, 'timeout')],
    ['a failure that is no refusal', new Error('x')],
  ])('STW-21 %s does not prove it', (_name, error) => {
    expect(isStartRefusal(error, false)).toBe(false);
  });

  it('STW-21 of a start sent again, not found does not prove it, and another refusal does', () => {
    expect(isStartRefusal(new ApiError(404, 'not_found'), true)).toBe(false);
    expect(isStartRefusal(new ApiError(503, 'writing_paused'), true)).toBe(
      true,
    );
  });

  it('STW-21 a refusal carries its code and nothing else', () => {
    const outcomeOf = (error: ApiError) =>
      isStartRefusal(error, false) && refusedOutcome(error);
    expect(outcomeOf(new ApiError(503, 'writing_paused'))).toEqual({
      refused: 'writing_paused',
    });
  });
});

describe('what a start that did not go says', () => {
  it.each([
    [
      'STW-14 an allowance that is not enough',
      { refused: 'allowance_used_up' },
      /^Your allowance is not enough for this\. Nothing was started/,
    ],
    [
      'STW-14 writing that is paused',
      { refused: 'writing_paused' },
      /paused for now\. Nothing was started/,
    ],
    [
      'STW-14 a Storyteller that is unavailable',
      { refused: 'profile_unavailable' },
      /Storyteller is unavailable\. Nothing was started\. Choose another/,
    ],
    [
      'STW-21 a refusal without its own words',
      { refused: 'not_offered' },
      /^This could not be started\. Nothing was started\.$/,
    ],
    [
      'STW-17 a record the browser cannot keep',
      'storage_unavailable',
      /cannot keep a record of the start, so nothing was sent/,
    ],
    [
      'STW-20 a start the server has no record of',
      'not_found',
      /no record of that start yet/,
    ],
  ] as const)('%s', (_name, outcome, words) => {
    const text = startProblem(outcome);
    expect(text).toMatch(words);
    expect(text).not.toMatch(/\$|never started/);
  });

  it.each<StartOutcome | null>([null, 'unknown', 'not_sent', { arrived: 'k' }])(
    'STW-30 nothing for %j',
    (outcome) => {
      expect(startProblem(outcome)).toBeNull();
    },
  );
});

describe('what a retry that failed says', () => {
  it.each([['not_retryable', /The retry was refused\. Nothing was started/]])(
    'STW-78 %s started nothing',
    (code, words) => {
      expect(retryProblem(new ApiError(409, code), 'opening')).toMatch(words);
    },
  );

  it.each([
    ['allowance_used_up', 402, /allowance is not enough.*Retry the opening/],
    ['writing_paused', 503, /paused.*Retry the opening after/],
    ['writing_unavailable', 503, /unavailable.*Retry the opening soon/],
  ])(
    'STW-80 %s is named, with nothing started and when to retry',
    (code, status, words) => {
      const text = retryProblem(new ApiError(status, code), 'opening');
      expect(text).toMatch(words);
      expect(text).toMatch(/Nothing was started/);
    },
  );

  it.each([
    ['allowance_used_up', 402],
    ['writing_paused', 503],
    ['writing_unavailable', 503],
  ])(
    'STW-98 STW-80 %s of a refused setup retry speaks of the setup',
    (code, status) => {
      const text = retryProblem(new ApiError(status, code), 'setup');
      expect(text).toMatch(/Retry the setup/);
      expect(text).not.toMatch(/opening/);
    },
  );

  it.each([
    ['a lost connection', new ApiError(0, 'transport')],
    ['a timeout', new ApiError(0, 'timeout')],
    ['a server failure', new ApiError(500, 'internal')],
    ['an outcome the server does not know', new ApiError(503, 'unknown')],
  ])('STW-78 after %s it is not known', (_name, error) => {
    const text = retryProblem(error, 'opening');
    expect(text).toMatch(/not yet known whether your retry was received/);
    expect(text).not.toMatch(/refused|nothing was started/i);
  });
});

describe('what a start says about too many at once and a used-up allowance', () => {
  const wait =
    'Three passages are already being written. Wait until one of them is finished.';

  it('STW-160 a start refused as steps_running says to wait', () => {
    const error = new ApiError(409, 'steps_running');
    expect(isStartRefusal(error, false)).toBe(true);
    expect(
      isStartRefusal(error, false) && startProblem(refusedOutcome(error)),
    ).toBe(`${wait} Nothing was started.`);
  });

  it('STW-160 a retry refused as steps_running says to wait', () => {
    const text = retryProblem(new ApiError(409, 'steps_running'), 'opening');
    expect(text).toContain(wait);
    expect(text).toMatch(/Nothing was started/);
  });

  it.fails('STW-161 a refused start says that the allowance is used up', () => {
    expect(startProblem({ refused: 'allowance_used_up' })).toBe(
      'Your allowance is used up. Nothing was started.',
    );
    expect(offerProblem('allowance_used_up')).toMatch(/used up/);
    expect(
      retryProblem(new ApiError(402, 'allowance_used_up'), 'opening'),
    ).toMatch(/used up/);
  });
});
