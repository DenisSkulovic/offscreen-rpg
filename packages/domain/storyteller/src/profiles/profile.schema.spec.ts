import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  mutationScopeSchema,
  pageLimitSchema,
  profileContentSchema,
  requestKeySchema,
  storedPresentationSchema,
  visibilityChangeSchema,
} from './profile.schema.js';

const base = { name: 'Dry wit', description: '', body: 'Narrate plainly.' };
const parse = (patch: object) =>
  profileContentSchema.safeParse({ ...base, ...patch }).success;

test('STL-10 STL-11 bounds are the E1 values: body 8 KiB bytes, name 120 units, description 512 units', () => {
  assert.ok(parse({}));
  assert.ok(parse({ body: 'a'.repeat(8192) }));
  assert.ok(!parse({ body: 'a'.repeat(8193) }));
  // 2-byte characters: 4097 of them exceed 8192 bytes though under 8192 units.
  assert.ok(!parse({ body: 'é'.repeat(4097) }));
  assert.ok(parse({ name: 'n' }));
  assert.ok(!parse({ name: '' }));
  assert.ok(parse({ name: 'n'.repeat(120) }));
  assert.ok(!parse({ name: 'n'.repeat(121) }));
  // An astral character is 2 UTF-16 units.
  assert.ok(parse({ name: '😀'.repeat(60) }));
  assert.ok(!parse({ name: '😀'.repeat(61) }));
  assert.ok(parse({ description: 'd'.repeat(512) }));
  assert.ok(!parse({ description: 'd'.repeat(513) }));
  assert.ok(parse({ description: '😀'.repeat(256) }));
  assert.ok(!parse({ description: '😀'.repeat(257) }));
});

test('STL-11 blank name or body and lone surrogates are refused; exact text is kept', () => {
  assert.ok(!parse({ name: '   ' }));
  assert.ok(!parse({ body: '\n ' }));
  assert.ok(!parse({ body: 'x\ud800' }));
  assert.ok(!parse({ name: 'x\ud800' }));
  assert.ok(!parse({ description: 'x\ud800' }));
  // NUL is refused at input rather than by PostgreSQL.
  assert.ok(!parse({ name: 'a\0b' }));
  assert.ok(!parse({ description: 'a\0b' }));
  assert.ok(!parse({ body: 'a\0b' }));
  assert.ok(!parse({ presentation: { accent: 'a\0b' } }));
  assert.ok(!parse({ presentation: { 'a\0b': 'accent' } }));
  const decomposed = 'é';
  const parsed = profileContentSchema.parse({ ...base, body: decomposed });
  assert.equal(parsed.body, decomposed);
});

test('STL-11 presentation: empty by default, at most 1,024 UTF-8 bytes as JSON, multibyte counted in bytes', () => {
  assert.deepEqual(profileContentSchema.parse(base).presentation, {});
  assert.ok(parse({ presentation: {} }));
  // `{"k":""}` is 8 bytes, so a 1,016-byte value makes exactly 1,024.
  assert.ok(parse({ presentation: { k: 'a'.repeat(1016) } }));
  assert.ok(!parse({ presentation: { k: 'a'.repeat(1017) } }));
  // '€' is 3 UTF-8 bytes: 338 of them plus 2 ASCII bytes is 1,016.
  assert.ok(parse({ presentation: { k: `${'€'.repeat(338)}aa` } }));
  assert.ok(!parse({ presentation: { k: `${'€'.repeat(338)}aaa` } }));
  // JSON escaping counts: each '"' serializes as 2 bytes.
  assert.ok(!parse({ presentation: { k: '"'.repeat(509) } }));
  assert.ok(parse({ presentation: { k: '"'.repeat(508) } }));
  // Many small entries are bounded by the whole map, not per entry.
  const many = Object.fromEntries(
    Array.from({ length: 100 }, (_, i) => [`key${String(i)}`, 'value']),
  );
  assert.ok(Buffer.byteLength(JSON.stringify(many), 'utf8') > 1024);
  assert.ok(!parse({ presentation: many }));
});

test('STL-44 at most 8 distinct skill versions per revision, none by default', () => {
  const id = (n: number) =>
    `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const ids = (n: number) => Array.from({ length: n }, (_, i) => id(i + 1));
  assert.deepEqual(profileContentSchema.parse(base).skillVersionIds, []);
  assert.ok(parse({ skillVersionIds: ids(8) }));
  assert.ok(!parse({ skillVersionIds: ids(9) }));
  assert.ok(!parse({ skillVersionIds: [id(1), id(1)] }));
  assert.ok(!parse({ skillVersionIds: ['one'] }));
});

test('STL-45 a profile has no setting beside its text: creative defaults are refused', () => {
  assert.ok(!parse({ creativeDefaults: null }));
  assert.ok(!parse({ creativeDefaults: { tone: { tags: ['dry'] } } }));
});

test('STL-36 a request key is 1 to 128 characters', () => {
  assert.ok(!requestKeySchema.safeParse('').success);
  assert.ok(requestKeySchema.safeParse('k').success);
  assert.ok(requestKeySchema.safeParse('k'.repeat(128)).success);
  assert.ok(!requestKeySchema.safeParse('k'.repeat(129)).success);
  assert.ok(
    !mutationScopeSchema.safeParse({ profileId: 'p', requestKey: 'k' }).success,
  );
});

test('STL-13 STL-18 a page holds 1 to 50 whole entries', () => {
  for (const limit of [1, 50]) {
    assert.equal(pageLimitSchema.parse(limit), limit);
  }
  for (const limit of [0, 51, 2.5, -1]) {
    assert.ok(!pageLimitSchema.safeParse(limit).success, String(limit));
  }
});

test('STL-15 enabling names the revision and disabling names none', () => {
  const expectedRevisionId = '00000000-0000-4000-8000-000000000001';
  const ok = (value: object) => visibilityChangeSchema.safeParse(value).success;
  assert.ok(ok({ isPublic: true, expectedRevisionId }));
  assert.ok(ok({ isPublic: false }));
  assert.ok(!ok({ isPublic: true }));
  assert.ok(!ok({ isPublic: false, expectedRevisionId }));
});

test('STL-21 a stored presentation is a map of strings', () => {
  assert.ok(!storedPresentationSchema.safeParse({ k: 1 }).success);
});

test(
  'STL-31 a profile revision carries an optional immutable portrait, copied with the profile',
  { todo: true },
);
