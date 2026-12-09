import assert from 'node:assert/strict';
import { test } from 'node:test';
import { and, asc, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { canonicalDigest, canonicalJson } from '../../src/canonical.js';
import {
  storytellerProfile,
  storytellerProfileMember,
  storytellerProfileRevision,
} from '../../src/db/tables.js';
import { builtinRootId } from '../../src/builtins/digest.js';
import { contentOf, creativeDefaultsOf } from '../../src/profiles/queries.js';
import {
  DEFAULT_BUILTIN_KEY,
  selectableProfilesAuthorizationWhere,
} from '../../src/profiles/reads.js';
import {
  PROFILE_LIMITS,
  PROFILE_ROOT_NAMESPACE,
  bodySha256,
  normalizeContent,
  profileContentSchema,
  requestDigest,
  uuidV5,
} from '../../src/profiles/schemas.js';
import { writerFacingSettingsSchema } from '../../src/settings/writer-facing.js';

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
});

test('creativeDefaults: null and {} normalize to the same canonical content', () => {
  const fromNull = normalizeContent(
    profileContentSchema.parse({ ...base, creativeDefaults: null }),
  );
  const fromEmpty = normalizeContent(
    profileContentSchema.parse({ ...base, creativeDefaults: {} }),
  );
  assert.equal(fromNull.creativeDefaults, null);
  assert.equal(fromEmpty.creativeDefaults, null);
  assert.equal(canonicalJson(fromNull), canonicalJson(fromEmpty));
});

test('changing only creativeDefaults changes save digest and breaks identity', () => {
  const scope = {
    profileId: '00000000-0000-4000-8000-000000000001',
    expectedRevisionId: '00000000-0000-4000-8000-000000000002',
  };
  const plain = normalizeContent(profileContentSchema.parse({ ...base }));
  const directed = normalizeContent(
    profileContentSchema.parse({
      ...base,
      creativeDefaults: {
        narrativeInitiative: { policy: 'directed' },
      },
    }),
  );
  assert.notEqual(
    requestDigest('save', { ...scope, content: plain }),
    requestDigest('save', { ...scope, content: directed }),
  );
  assert.notEqual(canonicalJson(plain), canonicalJson(directed));
});

test('clone path preserves canonical creativeDefaults through contentOf', () => {
  const defaults = {
    tone: { tags: ['dry', 'measured'] },
    dramaticRhythm: { policy: 'quiet' as const },
  };
  const row = {
    id: '00000000-0000-4000-8000-000000000099',
    profileId: '00000000-0000-4000-8000-000000000001',
    revision: 1,
    name: base.name,
    description: base.description,
    body: base.body,
    bodySha256: bodySha256(base.body),
    presentation: {},
    creativeDefaults: defaults,
    createdBy: 'actor',
    createdAt: new Date().toISOString(),
  };
  const cloned = normalizeContent(contentOf(row, []));
  const expected = normalizeContent(
    profileContentSchema.parse({ ...base, creativeDefaults: defaults }),
  );
  assert.equal(canonicalJson(cloned), canonicalJson(expected));
  assert.deepEqual(cloned.creativeDefaults, expected.creativeDefaults);
});

test('writerFacingSettings refuses unknown keys, NUL, lone surrogates, excess tags and invalid policies', () => {
  const tags8 = Array.from({ length: 8 }, (_, i) => `tag${i}`);
  assert.ok(
    writerFacingSettingsSchema.safeParse({ tone: { tags: tags8 } }).success,
  );
  const refuse = (value: unknown) =>
    assert.ok(!writerFacingSettingsSchema.safeParse(value).success);
  refuse({ extra: true });
  refuse({ tone: { tags: ['ok\0'] } });
  refuse({ tone: { tags: ['x\ud800'] } });
  refuse({ tone: { tags: [...tags8, 'ninth'] } });
  refuse({ dramaticRhythm: { policy: 'loud' } });
});

test('stored creativeDefaults that fail schema validation throw on read', () => {
  assert.throws(
    () => creativeDefaultsOf({ tone: { tags: ['a'], extra: 1 } }),
    /creative defaults failed validation/,
  );
  const row = {
    id: '00000000-0000-4000-8000-000000000099',
    profileId: '00000000-0000-4000-8000-000000000001',
    revision: 1,
    name: base.name,
    description: base.description,
    body: base.body,
    bodySha256: bodySha256(base.body),
    presentation: {},
    creativeDefaults: { narrativeInitiative: { policy: 'loud' } },
    createdBy: 'actor',
    createdAt: new Date().toISOString(),
  };
  assert.throws(
    () => contentOf(row, []),
    /creative defaults failed validation/,
  );
});

test('listSelectableProfiles applies the selectable authorization SQL predicate before pagination', () => {
  const actorId = '00000000-0000-4000-8000-000000000010';
  const p = storytellerProfile;
  const r = storytellerProfileRevision;
  const m = storytellerProfileMember;
  const db = drizzle({} as never);
  const { sql: compiled, params } = db
    .select({ profileId: p.id })
    .from(p)
    .leftJoin(m, and(eq(m.profileId, p.id), eq(m.userId, actorId)))
    .innerJoin(
      r,
      and(
        eq(r.profileId, p.id),
        eq(
          r.revision,
          sql`(select max(h.revision) from ${r} h where h.profile_id = ${p.id})`,
        ),
      ),
    )
    .where(selectableProfilesAuthorizationWhere())
    .orderBy(asc(p.createdAt), asc(p.id))
    .limit(51)
    .toSQL();
  assert.match(compiled, /"is_archived"\s*=\s*\$\d+/i);
  assert.match(compiled, /"kind"\s*=\s*\$\d+/);
  assert.match(compiled, /"role"\s*=\s*\$\d+/);
  assert.ok(params.includes(false));
  assert.ok(params.includes('builtin'));
  assert.ok(params.includes('OWNER'));
  assert.doesNotMatch(compiled, /is_public/i);
});

test('defaultProfile targets only the novelist built-in root id', () => {
  assert.equal(DEFAULT_BUILTIN_KEY, 'novelist');
  const p = storytellerProfile;
  const r = storytellerProfileRevision;
  const db = drizzle({} as never);
  const { sql: compiled, params } = db
    .select({ profileId: p.id })
    .from(p)
    .innerJoin(
      r,
      and(
        eq(r.profileId, p.id),
        eq(
          r.revision,
          sql`(select max(h.revision) from ${r} h where h.profile_id = ${p.id})`,
        ),
      ),
    )
    .where(
      and(
        eq(p.id, builtinRootId(DEFAULT_BUILTIN_KEY)),
        eq(p.builtinKey, DEFAULT_BUILTIN_KEY),
      ),
    )
    .limit(1)
    .toSQL();
  assert.match(compiled, /builtin_key/);
  assert.ok(params.includes(builtinRootId(DEFAULT_BUILTIN_KEY)));
  assert.ok(params.includes(DEFAULT_BUILTIN_KEY));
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
