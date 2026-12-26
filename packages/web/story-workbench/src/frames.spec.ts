import { describe, expect, it } from 'vitest';
import { ready } from '../test/fixtures/event-source';
import {
  id,
  LATEST,
  OTHER_STORY,
  OWNER_TAG,
  STORY,
} from '../test/fixtures/evidence';
import { isReadyFor, nextPreview, parseFrame } from './frames';

const who = { storyId: STORY, ownerTag: OWNER_TAG };
const frame = (value: object) => parseFrame(JSON.stringify(value));
const piece = (
  from: number,
  to: number,
  text: string,
  { attemptId = LATEST, step = 1 } = {},
) => ({
  type: 'preview' as const,
  attemptId,
  step,
  from,
  to,
  text,
});

describe('parseFrame', () => {
  it('SWB-7 reads a frame the schema accepts', () => {
    expect(frame({ type: 'changed' })).toEqual({ type: 'changed' });
  });

  it('SWB-7 refuses anything else', () => {
    expect(parseFrame(undefined)).toBeUndefined();
    expect(parseFrame({ type: 'changed' })).toBeUndefined();
    expect(parseFrame('not json')).toBeUndefined();
    expect(frame({ type: 'result' })).toBeUndefined();
    expect(frame({ type: 'changed', text: 'extra' })).toBeUndefined();
  });
});

describe('isReadyFor', () => {
  it('SWB-7 confirms only a ready frame naming this owner and this story', () => {
    expect(isReadyFor(frame(ready), who)).toBe(true);
    expect(isReadyFor(frame({ ...ready, storyId: OTHER_STORY }), who)).toBe(
      false,
    );
    expect(isReadyFor(frame({ ...ready, owner: 'other' }), who)).toBe(false);
    expect(isReadyFor(frame({ type: 'heartbeat' }), who)).toBe(false);
    expect(isReadyFor(undefined, who)).toBe(false);
  });
});

describe('nextPreview', () => {
  const first = nextPreview(undefined, piece(1, 2, 'Once '));

  it('SWB-30 joins pieces that follow on', () => {
    expect(nextPreview(first, piece(3, 3, 'upon'))).toEqual({
      attemptId: LATEST,
      step: 1,
      before: '',
      firstPiece: 1,
      lastPiece: 3,
      text: 'Once upon',
      interrupted: false,
    });
  });

  it('SWB-30 a gap clears the text and the attempt stays interrupted', () => {
    const gap = nextPreview(first, piece(7, 7, 'lost'));
    expect(gap).toEqual({
      attemptId: LATEST,
      step: 1,
      before: '',
      firstPiece: 1,
      lastPiece: 7,
      text: '',
      interrupted: true,
    });
    expect(nextPreview(gap, piece(8, 8, 'more'))).toMatchObject({
      text: '',
      interrupted: true,
    });
  });

  it('SWB-37 keeps where a text joined in the middle began', () => {
    const middle = nextPreview(undefined, piece(5, 6, 'upon a '));
    expect(nextPreview(middle, piece(7, 7, 'time'))).toMatchObject({
      firstPiece: 5,
      text: 'upon a time',
      interrupted: false,
    });
  });

  it('SWB-36 a new attempt starts again', () => {
    const gap = nextPreview(first, piece(7, 7, 'lost'));
    expect(nextPreview(gap, piece(1, 1, 'Anew', { attemptId: id(8) }))).toEqual(
      {
        attemptId: id(8),
        step: 1,
        before: '',
        firstPiece: 1,
        lastPiece: 1,
        text: 'Anew',
        interrupted: false,
      },
    );
  });
});

describe('a preview over several model steps', () => {
  const first = nextPreview(undefined, piece(1, 2, 'Once '));
  const next = (from: number, text: string) =>
    piece(from, from, text, { step: 2 });

  it('SWB-30 numbers that begin again with another step are no gap', () => {
    expect(nextPreview(first, next(1, 'upon'))).toMatchObject({
      text: 'Once upon',
      interrupted: false,
    });
  });

  it('SWB-30 SWB-37 numbers that begin again with a new try of a step are no gap, and its text replaces the try before', () => {
    expect(nextPreview(first, piece(1, 1, 'again'))).toMatchObject({
      text: 'again',
      interrupted: false,
    });
  });

  it('SWB-37 a new try replaces the text of its step only, also after a gap', () => {
    const second = nextPreview(first, next(1, 'upon'));
    expect(nextPreview(second, next(1, 'more'))).toMatchObject({
      text: 'Once more',
    });
    const gap = nextPreview(second, piece(7, 7, 'lost', { step: 2 }));
    expect(nextPreview(gap, next(1, 'anew'))).toMatchObject({
      text: 'Once anew',
      interrupted: false,
    });
  });

  it('SWB-37 a new try of a step that was joined late misses no earlier text', () => {
    const late = nextPreview(undefined, piece(4, 4, 'late'));
    expect(nextPreview(late, piece(1, 1, 'whole'))).toMatchObject({
      firstPiece: 1,
      text: 'whole',
    });
  });

  it('SWB-30 a step whose first pieces are lost has a gap, though its numbers follow on', () => {
    expect(nextPreview(first, next(3, 'lost'))).toMatchObject({
      text: '',
      interrupted: true,
    });
  });

  it('SWB-30 a gap interrupts its step only; the next one shows from its own first piece', () => {
    const gap = nextPreview(first, piece(7, 7, 'lost'));
    expect(nextPreview(gap, next(1, 'upon'))).toEqual({
      attemptId: LATEST,
      step: 2,
      before: '',
      firstPiece: 1,
      lastPiece: 1,
      text: 'upon',
      interrupted: false,
    });
    expect(nextPreview(gap, next(4, 'late'))).toMatchObject({
      firstPiece: 4,
      text: 'late',
      interrupted: false,
    });
  });
});
