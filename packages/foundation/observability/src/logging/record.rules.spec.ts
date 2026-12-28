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

test('OBS-66 OBS-67 long texts share what is not kept for short ones, the message first', () => {
  const long = 'v'.repeat(5000);

  const written = toWritableArguments([
    { a: long, b: long, status: 500 },
    long,
  ]);

  // 2048 are kept from long texts: 4096 for the message, 1 for the key `a`, 2047 for its value.
  expect(written).toStrictEqual([
    { a: `${'v'.repeat(2047)}[cut]`, b: '[cut]', status: 500 },
    `${'v'.repeat(4096)}[cut]`,
  ]);
});

test('OBS-67 a short text is written whole after any number of long ones', () => {
  const long = 'v'.repeat(5000);

  const [written] = toWritableArguments([
    { a: long, b: long, c: long, requestId: 'r'.repeat(36) },
  ]);

  expect(written).toMatchObject({ requestId: 'r'.repeat(36) });
});

test.each([null, 'm'])(
  'OBS-65 %s is not taken for a value that cannot be written',
  (value) => {
    expect(toWritableArguments([null, value])).toStrictEqual([null, value]);
  },
);

test('OBS-67 a message that stands first is not cut for the values after it', () => {
  const long = 'v'.repeat(5000);

  const [message] = toWritableArguments(['import failed %s %s', long, long]);

  expect(message).toBe('import failed %s %s');
});

test('OBS-65 an object whose toJSON gives itself is written, not marked as a circle', () => {
  const plain = {
    name: 'a',
    toJSON(): unknown {
      return this;
    },
  };

  const [written] = toWritableArguments([{ plain }]);

  expect(written).toMatchObject({ plain: { name: 'a' } });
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

test("OBS-61 of a child logger's fields, an error is summarized wherever it stands", () => {
  const written = toWritableFields({
    failed: new RangeError('p'),
    ctx: { failed: new TypeError('p') },
    errs: [new Error('p')],
  });

  expect(written).toStrictEqual({
    failed: { errorClass: 'RangeError' },
    ctx: { failed: { errorClass: 'TypeError' } },
    errs: [{ errorClass: 'Error' }],
  });
});

test("OBS-61 a child logger's req and res are left as they are for their serializers", () => {
  const req = { url: '/' };
  const res = { statusCode: 200 };

  const written = toWritableFields({ req, res });

  expect(Object.values(written)).toStrictEqual([req, res]);
  expect(Reflect.get(written, 'req')).toBe(req);
});

test('OBS-65 OBS-66 a long field of a child logger is cut, and one that cannot be read is marked', () => {
  const fields = Object.defineProperty({ long: 'v'.repeat(100_000) }, 'bad', {
    enumerable: true,
    get: (): never => {
      throw new Error('p');
    },
  });

  const written = toWritableFields(fields);

  expect(written).toStrictEqual({
    long: `${'v'.repeat(4096)}[cut]`,
    bad: '[unreadable]',
  });
});
