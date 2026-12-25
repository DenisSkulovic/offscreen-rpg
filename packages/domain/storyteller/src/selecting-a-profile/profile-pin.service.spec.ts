import assert from 'node:assert/strict';
import { test } from 'vitest';
import { scriptedDatabase, storedRow, storedRows } from '@offscreen/db/testing';
import {
  body,
  exact,
  id,
  missing,
  noRoot,
  profileId,
  roleOf,
  root,
  skillLinks,
} from '../../test/fixtures/scripted-profiles.js';
import { builtinRootId } from '../builtins/builtin-identity.rules.js';
import { skillVersion, type MemberRole } from '../db/tables/index.js';
import { bodySha256 } from '../profiles/profile-identity.rules.js';
import { ProfileRepository } from '../profiles/profile.repository.js';
import { RevisionRepository } from '../profiles/revision.repository.js';
import { CatalogueRepository } from '../reading-a-profile/catalogue.repository.js';
import { SkillRepository } from '../skills/skill.repository.js';
import { ProfilePinService } from './profile-pin.service.js';

const pins = new ProfilePinService(
  new ProfileRepository(),
  new RevisionRepository(),
  new CatalogueRepository(),
  new SkillRepository(),
);
const pin = { profileId, revisionId: id(2) };

test('STL-20 who may newly select a profile, decided under a share lock', async () => {
  const cases: [object, MemberRole | undefined, string][] = [
    [{}, 'OWNER', 'selectable'],
    [{ kind: 'builtin' }, undefined, 'selectable'],
    [{}, 'EDITOR', 'copy-first'],
    [{}, 'READER', 'copy-first'],
    [{ is_public: true }, undefined, 'copy-first'],
    [{}, undefined, 'not-available'],
    [{ is_archived: true }, 'OWNER', 'not-available'],
    [{ kind: 'builtin', is_archived: true }, undefined, 'not-available'],
  ];
  for (const [patch, role, status] of cases) {
    const { db, queries } = scriptedDatabase([
      root(patch),
      roleOf('alice', role),
      ...(status === 'selectable' ? [exact(2)] : []),
    ]);
    assert.deepEqual(
      await db.transaction((tx) => pins.requireSelectable(tx, 'alice', pin)),
      status === 'selectable' ? { status, pin } : { status },
      `${JSON.stringify(patch)} ${String(role)}`,
    );
    assert.ok(queries()[0]?.text.endsWith('for share'));
  }
});

test('STL-20 STL-40 a missing profile and a revision the profile does not have are not selectable', async () => {
  for (const script of [
    [noRoot],
    [root(), roleOf('alice', 'OWNER'), missing(2)],
  ]) {
    const { db } = scriptedDatabase(script);
    assert.deepEqual(
      await db.transaction((tx) => pins.requireSelectable(tx, 'alice', pin)),
      { status: 'not-available' },
    );
  }
});

test('STL-20 a malformed pin is refused before any query', async () => {
  const { db, queries } = scriptedDatabase();
  const bad = { profileId: 'p', revisionId: id(2) };
  await assert.rejects(
    db.transaction((tx) => pins.requireSelectable(tx, 'alice', bad)),
  );
  await assert.rejects(pins.readRevision(db, bad));
  assert.deepEqual(queries(), []);
});

test('STL-21 a pinned revision is read exactly, with its skills, without asking who owns or may see it', async () => {
  const { db, queries } = scriptedDatabase([
    exact(2, { presentation: { accent: 'red' }, name: 'Then' }),
    {
      ...skillLinks,
      values: [id(2)],
      answer: [{ revisionId: id(2), id: 's' }],
    },
  ]);
  assert.deepEqual(await pins.readRevision(db, pin), {
    profileId,
    revisionId: id(2),
    revision: 2,
    name: 'Then',
    description: '',
    body,
    bodySha256: bodySha256(body),
    presentation: { accent: 'red' },
    skillVersionIds: ['s'],
  });
  assert.equal(queries().length, 2);
});

test('STL-21 STL-33 a captured revision that is missing or does not match its digest is an integrity failure', async () => {
  await assert.rejects(
    pins.readRevision(scriptedDatabase([missing(2)]).db, pin),
    /profile revision missing/,
  );
  await assert.rejects(
    pins.readRevision(
      scriptedDatabase([exact(2, { body_sha256: 'f'.repeat(64) })]).db,
      pin,
    ),
    (error) =>
      error instanceof Error &&
      error.message.includes('does not match its digest') &&
      !error.message.includes(body),
  );
});

/** The one read of names, which must ask for exactly these revisions and no body. */
const named = (ids: readonly string[], answer: Record<string, string>[]) =>
  scriptedDatabase([
    {
      statement:
        /^select "id", "name" from "storyteller_profile_revision" where/,
      values: ids,
      times: 1,
      answer,
    },
  ]);

test('STL-46 the names of several revisions are one read, each revision asked for once', async () => {
  const { db, queries } = named(
    [id(2), id(3)],
    [
      { id: id(3), name: 'Dry wit' },
      { id: id(2), name: 'Novelist' },
    ],
  );
  const names = await pins.readNames(db, [id(2), id(3), id(2)]);
  assert.deepEqual(
    names,
    new Map([
      [id(3), 'Dry wit'],
      [id(2), 'Novelist'],
    ]),
  );
  assert.equal(queries().length, 1);
});

test('STL-46 no revisions are no read', async () => {
  const { db, queries } = scriptedDatabase();
  assert.deepEqual(await pins.readNames(db, []), new Map());
  assert.deepEqual(queries(), []);
});

test('STL-47 a missing revision among them is an integrity failure', async () => {
  const { db } = named([id(2), id(3)], [{ id: id(2), name: 'Novelist' }]);
  await assert.rejects(
    pins.readNames(db, [id(2), id(3)]),
    /profile revision missing/,
  );
});

test('STL-5 a revision number maps to its pin, or to nothing', async () => {
  const find = (answer: { id: string }[]) =>
    pins.findPin(
      scriptedDatabase([
        {
          statement: 'from "storyteller_profile_revision"',
          values: [profileId, 4],
          answer,
        },
      ]).db,
      { profileId, revision: 4 },
    );
  assert.deepEqual(await find([{ id: id(2) }]), pin);
  assert.equal(await find([]), undefined);
});

test('STL-19 the default profile is looked up as the novelist built-in root', async () => {
  const { db } = scriptedDatabase([
    {
      statement: 'from "storyteller_profile"',
      values: [builtinRootId('novelist'), 'novelist'],
    },
  ]);
  assert.deepEqual(await pins.findDefault(db), { status: 'unavailable' });
});

const version = (name: string, ident: string) =>
  storedRow(skillVersion, {
    id: ident,
    name,
    tree: { entries: {} },
    created_at: '2026-12-09 10:00:00+00',
  });

test('STL-44 a skill source refuses a missing version and two versions of one skill name', async () => {
  const source = (names: readonly string[], ids: readonly string[]) =>
    pins.openSkills(
      scriptedDatabase([
        {
          statement: 'from "skill_version"',
          answer: storedRows(names.map((name, i) => version(name, String(i)))),
        },
      ]).db,
      ids,
    );
  await assert.rejects(source([], ['a']), /skill version missing/);
  await assert.rejects(
    source(['craft', 'craft'], ['a', 'b']),
    /share one skill name/,
  );
});

test('STL-30 a skill source holds exactly the pinned versions, by name, each asked once', async () => {
  const { db } = scriptedDatabase([
    {
      statement: 'from "skill_version"',
      values: ['b', 'a'],
      answer: ({ text, values }) => {
        assert.equal(values.length, 2);
        return storedRows([version('voice', 'b'), version('beats', 'a')])({
          text,
          values,
        });
      },
    },
  ]);
  const source = await pins.openSkills(db, ['b', 'a', 'b']);
  assert.deepEqual(
    (await source.readdir('/')).map((entry) => entry.name),
    ['beats', 'voice'],
  );
});
