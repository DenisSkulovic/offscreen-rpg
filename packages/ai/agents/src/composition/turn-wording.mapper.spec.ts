// Specification of the digest of a turn's own sentences (AGT-200).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import * as resultWording from '../context/result-wording.rules.js';
import * as turnWording from '../turn/turn-wording.rules.js';
import {
  digestTurnWording,
  turnWordingDigest,
  type TurnWording,
} from './turn-wording.mapper.js';

const wording: TurnWording = { ...turnWording, ...resultWording };
const digest = digestTurnWording(wording);
const changes = (over: Partial<TurnWording>) =>
  digestTurnWording({ ...wording, ...over }) !== digest;

/** The wording with `word` changed wherever the sentence of `name` holds it. */
const reworded = (name: keyof TurnWording, word: string): boolean => {
  const said: unknown = wording[name];
  assert.ok(typeof said === 'function');
  return changes({
    [name]: (...args: unknown[]): unknown =>
      JSON.parse(
        JSON.stringify(Reflect.apply(said, undefined, args)).replace(
          word,
          `${word} anew`,
        ),
      ),
  });
};

test('AGT-200 the digest is a SHA-256 of the sentences that the running program has', () => {
  assert.match(turnWordingDigest(), /^[0-9a-f]{64}$/);
  assert.equal(turnWordingDigest(), digest);
});

test('AGT-200 one changed word of any sentence changes the digest, each branch included', () => {
  const words: readonly (readonly [keyof TurnWording, string])[] = [
    ['severalSubmissions', 'one submission'],
    ['heldBack', 'did not succeed'],
    ['failedCall', 'call'],
    // One place and several are told in different words.
    ['notOffered', 'call '],
    ['notOffered', 'calls '],
    ['tooManyCalls', 'at most'],
    ['attemptsExceeded', 'call is left'],
    ['attemptsExceeded', 'calls are left'],
    ['toolReminder', 'must call'],
    ['finalInstructions', 'Do not call tools'],
    ['finalInstructions', 'Call no other tool'],
    ['tooLargeNote', 'The change was made'],
    ['tooLargeNote', 'Ask for less'],
  ];
  for (const [name, word] of words) {
    assert.ok(reworded(name, word), `${name}: ${word}`);
  }
  // No sentence is left out of the table above.
  assert.deepEqual(
    [...new Set(words.map(([name]) => name)), 'WHAT_TO_DO'].toSorted(),
    Object.keys(wording).toSorted(),
  );
});

test('AGT-200 what stands between the items of a list is covered', () => {
  const joined = (items: readonly string[]) =>
    items.length > 1 ? [items.join('; ')] : items;
  assert.ok(
    changes({
      heldBack: (failed) => wording.heldBack(joined(failed)),
    }),
  );
  assert.ok(
    changes({
      notOffered: (places, offered) =>
        wording.notOffered(places, joined(offered)),
    }),
  );
  assert.ok(
    changes({
      notOffered: (places, offered) =>
        wording.notOffered(places, offered).replace(/(\d), (\d)/, '$1 and $2'),
    }),
  );
});

test('AGT-200 a changed, added or removed correction of a refused call changes the digest', () => {
  const corrections = [...wording.WHAT_TO_DO];
  for (const [code, said] of corrections) {
    assert.ok(
      changes({
        WHAT_TO_DO: new Map([...corrections, [code, `${said} anew`]]),
      }),
      code,
    );
  }
  assert.ok(
    changes({ WHAT_TO_DO: new Map([...corrections, ['new-code', 'New.']]) }),
  );
  assert.ok(changes({ WHAT_TO_DO: new Map(corrections.slice(1)) }));
});

test('AGT-200 the order of the sentences does not change the digest', () => {
  assert.equal(
    digestTurnWording({
      ...resultWording,
      ...turnWording,
      WHAT_TO_DO: new Map([...wording.WHAT_TO_DO].toReversed()),
    }),
    digest,
  );
});
