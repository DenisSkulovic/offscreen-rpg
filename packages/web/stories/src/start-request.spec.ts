import { describe, expect, it } from 'vitest';
import { id, profile } from '../test/fixtures/api';
import {
  EMPTY_DRAFT,
  outcomeInMode,
  toStartRequest,
  writerRefusal,
} from './start-request';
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

  it('STW-11 STW-48 is none with a wrong prompt or without a maximum', () => {
    expect(toStartRequest({ ...draft, premise: '  ' }, '5')).toBeNull();
    expect(toStartRequest(draft, null)).toBeNull();
  });

  it('STW-12 STW-44 STW-48 carries the collections, the inspection and the scripted mode that were chosen', () => {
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

  it('STW-43 STW-47 names the chosen revision, with its text only when that was edited', () => {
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

  it('STW-48 a refused Begin speaks, and lends its maximum, only in its own mode', () => {
    expect(outcomeInMode(last, 'live')).toEqual({ outcome, maximum: '9' });
    expect(outcomeInMode(last, 'scripted')).toEqual({ outcome: null });
  });

  it('STW-48 a refused start sent again speaks in every mode, and lends its maximum only in its own', () => {
    const resent = { ...last, resent: true };
    expect(outcomeInMode(resent, 'scripted')).toEqual({ outcome });
    expect(outcomeInMode(resent, 'live')).toEqual({ outcome, maximum: '9' });
  });

  it('STW-48 any other outcome speaks in every mode, and there is none before a start', () => {
    const lost = { ...last, outcome: 'not_found' } as const;
    expect(outcomeInMode(lost, 'scripted')).toEqual({ outcome: 'not_found' });
    expect(outcomeInMode(null, 'live')).toEqual({ outcome: null });
    const sending = { ...last, outcome: 'sending' } as const;
    expect(outcomeInMode(sending, 'live')).toEqual({ outcome: null });
  });
});

describe('an unavailable Storyteller', () => {
  const chosen = { profile: profile(1, 'Novelist'), prompt: 'Mine' };
  const last: LastStart = {
    mode: 'live',
    profileId: id(1),
    resent: false,
    outcome: { refused: 'profile_unavailable' },
  };

  it('STW-43 is said at the picker while it is the chosen one, the default included', () => {
    expect(writerRefusal(last, chosen)).toBe('shown');
    const other = { ...chosen, profile: profile(2, 'Observer') };
    expect(writerRefusal(last, other)).toBe('corrected');
    const byDefault = { ...last, profileId: undefined };
    expect(writerRefusal(byDefault, undefined)).toBe('shown');
  });

  it('STW-43 STW-48 is not the picker’s to say of a start sent again, or of another outcome', () => {
    expect(writerRefusal({ ...last, resent: true }, chosen)).toBe('none');
    const paused = { refused: 'writing_paused' } as const;
    expect(writerRefusal({ ...last, outcome: paused }, chosen)).toBe('none');
    expect(writerRefusal({ ...last, outcome: 'unknown' }, chosen)).toBe('none');
    expect(writerRefusal(null, chosen)).toBe('none');
  });
});
