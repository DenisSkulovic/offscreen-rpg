import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { canonicalDigest } from '../../src/canonical.rules.js';
import { builtinRootId } from '../../src/builtins/builtin-identity.rules.js';
import { createStorytellerServices } from '../../src/index.js';
import { ProfilePinService } from '../../src/selecting-a-profile/profile-pin.service.js';
import { DEFAULT_BUILTIN_KEY } from '../../src/selecting-a-profile/default-profile.rules.js';
import { ProfileRepository } from '../../src/profiles/profile.repository.js';
import { RevisionRepository } from '../../src/profiles/revision.repository.js';
import { SkillRepository } from '../../src/skills/skill.repository.js';
import { PROFILE_LIMITS } from '../../src/schemas/storyteller.schema.js';
import {
  PROFILE_ROOT_NAMESPACE,
  bodySha256,
  requestDigest,
  uuidV5,
} from '../../src/profiles/profile-identity.rules.js';
import { normalizeContent } from '../../src/profiles/content.rules.js';
import { profileContentSchema } from '../../src/profiles/profile.schema.js';

const base = { name: 'Dry wit', description: '', body: 'Narrate plainly.' };
const parse = (patch: object) =>
  profileContentSchema.safeParse({ ...base, ...patch }).success;

test('bounds are the E1 values: body 8 KiB bytes, name 120 units, description 512 units', () => {
  assert.ok(parse({}));
  assert.ok(parse({ body: 'a'.repeat(PROFILE_LIMITS.bodyBytes) }));
  assert.ok(!parse({ body: 'a'.repeat(PROFILE_LIMITS.bodyBytes + 1) }));
  // 2-byte characters: 4097 of them exceed 8192 bytes though under 8192 units.
  assert.ok(!parse({ body: 'é'.repeat(4097) }));
  assert.ok(parse({ name: 'n'.repeat(120) }));
  assert.ok(!parse({ name: 'n'.repeat(121) }));
  // An astral character is 2 UTF-16 units.
  assert.ok(!parse({ name: '😀'.repeat(61) }));
  assert.ok(parse({ description: 'd'.repeat(512) }));
  assert.ok(!parse({ description: 'd'.repeat(513) }));
});

test('blank name or body and lone surrogates are refused; exact text is kept', () => {
  assert.ok(!parse({ name: '   ' }));
  assert.ok(!parse({ body: '\n ' }));
  assert.ok(!parse({ body: 'x\ud800' }));
  // NUL is refused at input rather than by PostgreSQL.
  assert.ok(!parse({ name: 'a\0b' }));
  assert.ok(!parse({ description: 'a\0b' }));
  assert.ok(!parse({ body: 'a\0b' }));
  assert.ok(!parse({ presentation: { accent: 'a\0b' } }));
  assert.ok(!parse({ presentation: { 'a\0b': 'accent' } }));
  const decomposed = 'é';
  const parsed = profileContentSchema.parse({ ...base, body: decomposed });
  assert.equal(parsed.body, decomposed);
});

test('presentation: empty by default, at most 1,024 UTF-8 bytes as JSON, multibyte counted in bytes', () => {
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

test('at most 8 distinct skill versions per revision', () => {
  const id = (n: number) =>
    `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const ids = (n: number) => Array.from({ length: n }, (_, i) => id(i + 1));
  assert.ok(parse({ skillVersionIds: ids(8) }));
  assert.ok(!parse({ skillVersionIds: ids(9) }));
  assert.ok(!parse({ skillVersionIds: [id(1), id(1)] }));
});

test('digest canonicalization ignores key order and skill order, binds scope', () => {
  const a = normalizeContent(
    profileContentSchema.parse({
      ...base,
      skillVersionIds: [
        '00000000-0000-4000-8000-000000000002',
        '00000000-0000-4000-8000-000000000001',
      ],
    }),
  );
  const b = normalizeContent(
    profileContentSchema.parse({
      skillVersionIds: [
        '00000000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000002',
      ],
      body: base.body,
      description: base.description,
      name: base.name,
    }),
  );
  const scope = { profileId: 'p', expectedRevisionId: 'r' };
  assert.equal(
    requestDigest('save', { ...scope, content: a }),
    requestDigest('save', {
      content: b,
      expectedRevisionId: 'r',
      profileId: 'p',
    }),
  );
  assert.notEqual(
    requestDigest('save', { ...scope, content: a }),
    requestDigest('save', { ...scope, expectedRevisionId: 'r2', content: a }),
  );
  assert.notEqual(
    requestDigest('save', { x: 1 }),
    requestDigest('restore', { x: 1 }),
  );
  assert.match(bodySha256('x'), /^[0-9a-f]{64}$/);
  assert.throws(() => canonicalDigest({ n: 1.5 }));
  // A value without one canonical text has no identity.
  assert.throws(() => canonicalDigest({ at: new Date(0) }), /not canonical/);
});

test('a profile has no setting beside its text: creative defaults are refused', () => {
  assert.ok(!parse({ creativeDefaults: null }));
  assert.ok(!parse({ creativeDefaults: { tone: { tags: ['dry'] } } }));
});

test('the default profile is looked up as the novelist built-in root', async () => {
  const asked: unknown[] = [];
  const service = new ProfilePinService(
    new ProfileRepository(),
    new RevisionRepository(),
    {
      findBuiltinHead: (_executor, profileId, key) => {
        asked.push(profileId, key);
        return Promise.resolve(undefined);
      },
    },
    new SkillRepository(),
  );
  assert.deepEqual(await service.findDefault(scriptedDatabase().db), {
    status: 'unavailable',
  });
  assert.equal(DEFAULT_BUILTIN_KEY, 'novelist');
  assert.deepEqual(asked, [builtinRootId('novelist'), 'novelist']);
});

test('uuid v5 matches the RFC 9562 example and is deterministic', () => {
  // RFC 4122 appendix B style vector: DNS namespace, "www.example.com".
  assert.equal(
    uuidV5('6ba7b810-9dad-11d1-80b4-00c04fd430c8', 'www.example.com'),
    '2ed6657d-e927-568b-95e1-2665a8aea6a2',
  );
  assert.equal(
    uuidV5(PROFILE_ROOT_NAMESPACE, 'k'),
    uuidV5(PROFILE_ROOT_NAMESPACE, 'k'),
  );
  assert.notEqual(
    uuidV5(PROFILE_ROOT_NAMESPACE, 'k'),
    uuidV5(PROFILE_ROOT_NAMESPACE, 'k2'),
  );
});

test('STL-9 a selectable entry carries the instructions of its head revision', async () => {
  const row = {
    id: '00000000-0000-4000-8000-000000000001',
    createdAt: '2026-12-07 10:00:00+00',
    headRevisionId: '00000000-0000-4000-8000-000000000002',
    headRevision: 2,
    kind: 'builtin',
    builtinKey: 'novelist',
    name: 'Novelist',
    description: 'd',
    instructions: 'Narrate plainly.',
    presentation: {},
  };
  const { db } = scriptedDatabase([
    {
      statement: 'from "storyteller_profile"',
      values: ['alice', 'builtin', 'OWNER', false],
      times: 2,
      answer: [row, row],
    },
  ]);
  const page = await createStorytellerServices().reading.listSelectable(
    db,
    'alice',
    { limit: 1 },
  );
  assert.ok('items' in page && page.nextCursor !== undefined);
  assert.equal(page.items[0]?.instructions, 'Narrate plainly.');
  const next = await createStorytellerServices().reading.listSelectable(
    db,
    'alice',
    {
      cursor: page.nextCursor,
    },
  );
  assert.ok('items' in next && next.nextCursor === undefined);
  assert.equal(next.items[0]?.instructions, 'Narrate plainly.');
});

test(
  'STL-31 a profile revision carries an optional immutable portrait, copied with the profile',
  { todo: true },
);
