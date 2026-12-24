import { describe, expect, it } from 'vitest';
import { lastStart, toStartRequest } from './start-request';

const choices = {
  mode: 'live',
  maximum: '5',
  premise: 'A lighthouse.',
  chosen: undefined,
  references: [],
  inspect: false,
} as const;

describe('start request', () => {
  it('STW-34 makes the request from the prompt and the maximum shown', () => {
    expect(toStartRequest(choices)).toEqual({
      mode: 'live',
      maximum: '5',
      prompt: 'A lighthouse.',
    });
  });

  it('STW-11 makes none from a blank prompt or without a maximum', () => {
    expect(toStartRequest({ ...choices, premise: '  ' })).toBeNull();
    expect(toStartRequest({ ...choices, maximum: null })).toBeNull();
  });

  it('STW-48 keeps a refusal of a Begin to the mode it was sent in', () => {
    const refused = {
      outcome: 'unknown' as const,
      sentMode: 'live' as const,
      resent: false,
    };
    expect(lastStart(refused, 'scripted').maximum).toBeUndefined();
  });
});
