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
const piece = (from: number, to: number, text: string, attemptId = LATEST) => ({
  type: 'preview' as const,
  attemptId,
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

  it('SWB-10 joins pieces that follow on', () => {
    expect(nextPreview(first, piece(3, 3, 'upon'))).toEqual({
      attemptId: LATEST,
      firstPiece: 1,
      lastPiece: 3,
      text: 'Once upon',
      interrupted: false,
    });
  });

  it('SWB-10 a gap clears the text and the attempt stays interrupted', () => {
    const gap = nextPreview(first, piece(7, 7, 'lost'));
    expect(gap).toEqual({
      attemptId: LATEST,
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

  it('SWB-10 keeps where a text joined in the middle began', () => {
    const middle = nextPreview(undefined, piece(5, 6, 'upon a '));
    expect(nextPreview(middle, piece(7, 7, 'time'))).toMatchObject({
      firstPiece: 5,
      text: 'upon a time',
      interrupted: false,
    });
  });

  it('SWB-10 a new attempt starts again', () => {
    const gap = nextPreview(first, piece(7, 7, 'lost'));
    expect(nextPreview(gap, piece(1, 1, 'Anew', id(8)))).toEqual({
      attemptId: id(8),
      firstPiece: 1,
      lastPiece: 1,
      text: 'Anew',
      interrupted: false,
    });
  });
});

it.todo('SWB-30 a gap in a preview is judged within its model step');
