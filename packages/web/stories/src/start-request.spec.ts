import { describe, expect, it } from 'vitest';
import { id, profile } from '../test/fixtures/api';
import {
  EMPTY_DRAFT,
  outcomeInMode,
  toStartRequest,
  unsaidOutcome,
} from './start-request';
import type { LastStart } from './start.types';

const draft = { ...EMPTY_DRAFT, premise: '  A lighthouse. ' };

describe('the start the form makes', () => {
  it('STW-11 STW-34 STW-12 is the prompt as typed, and nothing the participant did not choose', () => {
    expect(toStartRequest(draft)).toEqual({
      mode: 'live',
      prompt: '  A lighthouse. ',
    });
  });

  it('STW-11 STW-72 is none with a wrong prompt', () => {
    expect(toStartRequest({ ...draft, premise: '  ' })).toBeNull();
  });

  it('STW-44 STW-48 STW-72 carries the collections, the inspection and the scripted mode that were chosen', () => {
    const references = [{ collectionId: id(21), title: 'Lore' }];
    expect(
      toStartRequest({ ...draft, references, inspect: true, scripted: true }),
    ).toMatchObject({
      mode: 'scripted',
      references: [id(21)],
      inspect: true,
    });
  });

  it('STW-62 STW-47 names the chosen revision, with its text only when that was edited', () => {
    const chosen = {
      profile: { ...profile(1, 'Novelist'), headRevision: 3 },
      prompt: 'Novelist instructions',
    };
    const plain = toStartRequest({ ...draft, chosen });
    expect(plain).toMatchObject({ profile: { id: id(1), revision: 3 } });
    expect(plain).not.toHaveProperty('storytellerPrompt');
    const prompt = 'Novelist instructions ';
    expect(
      toStartRequest({ ...draft, chosen: { ...chosen, prompt } }),
    ).toMatchObject({
      profile: { id: id(1), revision: 3 },
      storytellerPrompt: prompt,
    });
  });
});

describe('what the last start says of the chosen mode', () => {
  const outcome = { refused: 'writing_paused' } as const;
  const last: LastStart = { mode: 'live', resent: false, outcome };

  it('STW-74 a refused Begin speaks only in its own mode', () => {
    expect(outcomeInMode(last, 'live')).toEqual(outcome);
    expect(outcomeInMode(last, 'scripted')).toBeNull();
  });

  it('STW-74 a refused start sent again speaks in every mode', () => {
    const resent = { ...last, resent: true };
    expect(outcomeInMode(resent, 'scripted')).toEqual(outcome);
    expect(outcomeInMode(resent, 'live')).toEqual(outcome);
  });

  it('STW-74 any other outcome speaks in every mode, and there is none before a start', () => {
    const lost = { ...last, outcome: 'not_found' } as const;
    expect(outcomeInMode(lost, 'scripted')).toBe('not_found');
    expect(outcomeInMode(null, 'live')).toBeNull();
    const sending = { ...last, outcome: 'sending' } as const;
    expect(outcomeInMode(sending, 'live')).toBeNull();
  });
});

describe('unsaidOutcome', () => {
  it('STW-146 leaves out only a refusal for the reason already said above', () => {
    const paused = { refused: 'writing_paused' } as const;
    expect(unsaidOutcome(paused, 'writing_paused')).toBeNull();
    expect(unsaidOutcome(paused, 'allowance_used_up')).toBe(paused);
    expect(unsaidOutcome(paused, null)).toBe(paused);
    expect(unsaidOutcome('unknown', null)).toBe('unknown');
    expect(unsaidOutcome(null, null)).toBeNull();
  });
});
