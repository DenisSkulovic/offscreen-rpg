import { expect, test } from 'vitest';

import { toWritableArguments, toWritableFields } from './record.rules.js';

test('OBS-66 one call writes at most 128 values, and marks that there were more', () => {
  const many = Array.from({ length: 200 }, () => 1);

  const written = toWritableArguments([{ many }]);

  // The field `many` is itself one of the 128.
  expect(written).toStrictEqual([
    { many: [...Array.from({ length: 127 }, () => 1), '[cut]'] },
  ]);
});

test('OBS-66 a value nested deeper than five objects is marked', () => {
  const written = toWritableArguments([
    { a: { b: { c: { d: { e: { f: 1 } } } } } },
  ]);

  expect(written).toStrictEqual([{ a: { b: { c: { d: { e: '[cut]' } } } } }]);
});

test('OBS-66 the values of one call share 8192 characters, the message first', () => {
  const long = 'v'.repeat(5000);

  const written = toWritableArguments([{ a: long, b: long }, long]);

  // 4096 for the message, then `a` and what is left for its value, then `b` with nothing left.
  expect(written).toStrictEqual([
    { a: `${'v'.repeat(4095)}[cut]`, '[cut]': '[cut]' },
    `${'v'.repeat(4096)}[cut]`,
  ]);
});

test('OBS-61 of an error only the class and a code that is a plain word are written', () => {
  const refused = Object.assign(new TypeError('private'), { code: 'E_NO' });
  const odd = Object.assign(new TypeError('private'), { code: 'two words' });

  const written = toWritableArguments([{ refused, odd }]);

  expect(written).toStrictEqual([
    {
      refused: { errorClass: 'TypeError', code: 'E_NO' },
      odd: { errorClass: 'TypeError' },
    },
  ]);
});

test('OBS-61 of a child logger, a field that is an error is summarized and another is kept as it is', () => {
  const request = { url: '/' };

  const written = toWritableFields({ request, failed: new RangeError('p') });

  expect(written).toStrictEqual({
    request,
    failed: { errorClass: 'RangeError' },
  });
});
