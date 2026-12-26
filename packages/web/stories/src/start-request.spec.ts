import { describe, expect, it } from 'vitest';
import { id, profile } from '../test/fixtures/api';
import { EMPTY_DRAFT, outcomeInMode, toStartRequest } from './start-request';
import type { LastStart } from './start.types';

const draft = { ...EMPTY_DRAFT, premise: '  A lighthouse. ' };

describe('the start the form makes', () => {
  it('STW-11 STW-34 STW-12 is the prompt as typed and the maximum, and nothing the participant did not choose', () => {
    expect(toStartRequest(draft, '5')).toEqual({
      mode: 'live',
      maximum: '5',
      prompt: '  A lighthouse. ',
    });
  });

  it('STW-56 STW-73 is none with a wrong prompt or without a maximum', () => {
    expect(toStartRequest({ ...draft, premise: '  ' }, '5')).toBeNull();
    expect(toStartRequest(draft, null)).toBeNull();
  });

  it('STW-44 STW-57 STW-72 carries the collections, the inspection and the scripted mode that were chosen', () => {
    const references = [{ collectionId: id(21), title: 'Lore' }];
    expect(
      toStartRequest(
        { ...draft, references, inspect: true, scripted: true },
        '7',
      ),
    ).toMatchObject({
      mode: 'scripted',
      maximum: '7',
      references: [id(21)],
      inspect: true,
    });
  });

  it('STW-62 STW-47 names the chosen revision, with its text only when that was edited', () => {
    const chosen = {
      profile: { ...profile(1, 'Novelist'), headRevision: 3 },
      prompt: 'Novelist instructions',
    };
    const plain = toStartRequest({ ...draft, chosen }, '5');
    expect(plain).toMatchObject({ profile: { id: id(1), revision: 3 } });
    expect(plain).not.toHaveProperty('storytellerPrompt');
    const prompt = 'Novelist instructions ';
    expect(
      toStartRequest({ ...draft, chosen: { ...chosen, prompt } }, '5'),
    ).toMatchObject({
      profile: { id: id(1), revision: 3 },
      storytellerPrompt: prompt,
    });
  });
});

describe('what the last start says of the chosen mode', () => {
  const outcome = { refused: 'maximum_changed', maximum: '9' } as const;
  const last: LastStart = { mode: 'live', resent: false, outcome };

  it('STW-74 a refused Begin speaks, and lends its maximum, only in its own mode', () => {
    expect(outcomeInMode(last, 'live')).toEqual({ outcome, maximum: '9' });
    expect(outcomeInMode(last, 'scripted')).toEqual({ outcome: null });
  });

  it('STW-74 a refused start sent again speaks in every mode, and lends its maximum only in its own', () => {
    const resent = { ...last, resent: true };
    expect(outcomeInMode(resent, 'scripted')).toEqual({ outcome });
    expect(outcomeInMode(resent, 'live')).toEqual({ outcome, maximum: '9' });
  });

  it('STW-74 any other outcome speaks in every mode, and there is none before a start', () => {
    const lost = { ...last, outcome: 'not_found' } as const;
    expect(outcomeInMode(lost, 'scripted')).toEqual({ outcome: 'not_found' });
    expect(outcomeInMode(null, 'live')).toEqual({ outcome: null });
    const sending = { ...last, outcome: 'sending' } as const;
    expect(outcomeInMode(sending, 'live')).toEqual({ outcome: null });
  });
});
