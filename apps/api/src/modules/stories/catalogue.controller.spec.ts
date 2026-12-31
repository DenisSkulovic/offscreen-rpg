import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'vitest';
import { z } from 'zod';
import type { StarterRelease } from '@offscreen/content-packages';
import type { Database } from '@offscreen/db';
import type { StorytellerServices } from '@offscreen/storyteller';
import {
  declared,
  parameterSchema,
} from '../../../test/fixtures/controller-route.js';
import { operations } from '../../../test/fixtures/controller-replies.js';
import { stub } from '../../../test/fixtures/stub.js';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { CatalogueController } from './catalogue.controller.js';

const PIN = {
  profileId: '11111111-1111-4111-8111-111111111111',
  revisionId: '22222222-2222-4222-8222-222222222222',
};
const PROFILE = {
  profileId: PIN.profileId,
  headRevisionId: PIN.revisionId,
  headRevision: 1,
  kind: 'builtin',
  builtinKey: 'default',
  name: 'Narrator',
  description: null,
  instructions: 'Tell it.',
  presentation: {},
};
const TEMPLATE = {
  key: 'harbour',
  title: 'Harbour',
  summary: 'A port.',
};

const request = stub<AuthenticatedRequest>({
  user: {
    id: 'user-1',
    name: 'Ada',
    email: 'ada@example.com',
    ownerTag: 't',
    accountTag: 'a',
  },
});

function catalogue(release: StarterRelease | null = null) {
  const list = operations();
  const pin = operations();
  const db = stub<Database['db']>({});
  const controller = new CatalogueController(
    stub<Database>({ db }),
    release,
    stub<StorytellerServices>({
      reading: stub<StorytellerServices['reading']>({
        listSelectable: list.later('listSelectable'),
      }),
      pins: stub<StorytellerServices['pins']>({
        findDefault: pin.later('findDefault'),
      }),
    }),
  );
  return { controller, db, list, pin };
}

const refusal = (code: string) => (error: unknown) =>
  error instanceof RefusalError && error.code === code;

test("API-1 API-20 the selectable profiles are read as the session's user, from the cursor when one is given", async () => {
  for (const [cursor, options] of [
    [undefined, {}],
    ['c2', { cursor: 'c2' }],
  ] as const) {
    const { controller, db, list, pin } = catalogue();
    list.reply.value = { items: [PROFILE], nextCursor: 'c3' };
    pin.reply.value = { status: 'available', pin: PIN };
    assert.deepEqual(
      await controller.profiles(request, {
        selectable: 'true',
        ...(cursor !== undefined && { cursor }),
      }),
      { default: PIN, items: [PROFILE], nextCursor: 'c3' },
    );
    assert.equal(list.calls[0]?.[1], db);
    assert.deepEqual(list.calls[0].slice(2), ['user-1', options]);
    assert.equal(pin.calls[0]?.[1], db);
  }
});

test('API-1 an unavailable default is answered as none', async () => {
  const { controller, list, pin } = catalogue();
  list.reply.value = { items: [] };
  pin.reply.value = { status: 'unavailable' };
  assert.deepEqual(await controller.profiles(request, { selectable: 'true' }), {
    default: null,
    items: [],
  });
});

test('API-14 API-21 a cursor the storyteller refuses is an invalid request, and no default is looked up', async () => {
  const { controller, list, pin } = catalogue();
  list.reply.value = { status: 'invalid_cursor' };
  await assert.rejects(
    controller.profiles(request, { selectable: 'true', cursor: 'x' }),
    refusal('invalid_request'),
  );
  assert.deepEqual(pin.calls, []);
});

test('API-34 a profile with a field the public schema does not name is never sent', async () => {
  const { controller, list, pin } = catalogue();
  list.reply.value = { items: [{ ...PROFILE, ownerId: 'user-2' }] };
  pin.reply.value = { status: 'unavailable' };
  await assert.rejects(controller.profiles(request, { selectable: 'true' }), {
    name: 'ZodError',
  });
});

test('API-14 only the selectable catalogue is a player route', () => {
  const schema = parameterSchema(CatalogueController, 'profiles', 1);
  assert.equal(schema.safeParse({ selectable: 'true' }).success, true);
  for (const query of [
    {},
    { selectable: 'false' },
    { selectable: 'true', cursor: '' },
    { selectable: 'true', cursor: 'x'.repeat(513) },
    { selectable: 'true', state: 'archived' },
  ]) {
    assert.equal(schema.safeParse(query).success, false, JSON.stringify(query));
  }
});

test('API-1 API-34 the starter templates are listed with their texts and only their public fields', () => {
  const release = stub<StarterRelease>({
    listTemplates: () => [
      { ...TEMPLATE, path: 'internal' },
      { ...TEMPLATE, key: 'bare' },
    ],
    getTemplate: (key: string) =>
      key === 'harbour'
        ? stub<NonNullable<ReturnType<StarterRelease['getTemplate']>>>({
            text: 'The tide.',
          })
        : undefined,
  });
  const retired = { version: 1, digest: '' };
  assert.deepEqual(catalogue(release).controller.templates(), {
    items: [
      { ...TEMPLATE, ...retired, text: 'The tide.' },
      { ...TEMPLATE, ...retired, key: 'bare', text: undefined },
    ],
  });
});

test('API-4 without the starter release the templates answer unavailable', () => {
  assert.throws(
    () => catalogue(null).controller.templates(),
    refusal('unavailable'),
  );
});

test('API-23 the catalogue routes require the owner tag', () => {
  for (const route of ['profiles', 'templates']) {
    assert.deepEqual(declared(CatalogueController, route).guards, [
      'OwnerTagGuard',
    ]);
  }
});

test('API-126 each starter carries version 1 and an empty digest', () => {
  const listed = { key: 'harbour', title: 'Harbour', summary: 'A port.' };
  const release = stub<StarterRelease>({
    listTemplates: () => [listed],
    getTemplate: () => undefined,
  });
  assert.deepEqual(catalogue(release).controller.templates(), {
    items: [{ ...listed, version: 1, digest: '', text: undefined }],
  });
});

// #280: the routes are not built, so the generated description is what can be asked.
const described = async () =>
  z
    .object({ paths: z.record(z.string(), z.record(z.string(), z.unknown())) })
    .parse(
      JSON.parse(
        await readFile(
          new URL('../../../openapi.json', import.meta.url),
          'utf8',
        ),
      ),
    ).paths;

test('API-122 the starters are listed at /api/starters', async () => {
  assert.ok((await described())['/api/starters']?.get);
});

test('API-123 one starter with its setup is read at /api/starters/{key}', async () => {
  assert.ok((await described())['/api/starters/{key}']?.get);
});

test('API-124 a start takes the key of a starter', async () => {
  const start = (await described())['/api/stories']?.post;
  assert.match(JSON.stringify(start), /"starter":/);
});

const PREPARED = {
  text: 'A lighthouse.',
  storyteller: 'novelist',
  setup: {
    documents: [{ path: 'keeper.md', text: 'Ada.' }],
    atHand: ['keeper.md'],
  },
};
const offered = (key: string) => ({ key, title: key, summary: 'A port.' });
const shelved = () =>
  stub<StarterRelease>({
    listTemplates: () => [offered('lighthouse'), offered('bare')],
    getTemplate: (key: string) => {
      const found = new Map<string, object>([
        ['lighthouse', PREPARED],
        [
          'bare',
          { text: 'The tide.', storyteller: undefined, setup: undefined },
        ],
      ]).get(key);
      return (
        found &&
        stub<NonNullable<ReturnType<StarterRelease['getTemplate']>>>(found)
      );
    },
  });

test('API-122 each starter is listed with its prompt, its Storyteller and whether it has a setup', () => {
  assert.deepEqual(catalogue(shelved()).controller.starters(), {
    items: [
      {
        ...offered('lighthouse'),
        prompt: PREPARED.text,
        storyteller: 'novelist',
        hasSetup: true,
      },
      { ...offered('bare'), prompt: 'The tide.', hasSetup: false },
    ],
  });
});

test('API-123 a starter with a setup is read with its documents; any other key is not found', () => {
  const { controller } = catalogue(shelved());
  assert.deepEqual(controller.starterSetup('lighthouse'), {
    key: 'lighthouse',
    ...PREPARED.setup,
  });
  for (const key of ['bare', 'gone']) {
    assert.throws(() => controller.starterSetup(key), refusal('not_found'));
  }
});

test('API-4 API-23 the starters need the release and the owner tag', () => {
  assert.throws(
    () => catalogue(null).controller.starters(),
    refusal('unavailable'),
  );
  for (const route of ['starters', 'starterSetup']) {
    assert.deepEqual(declared(CatalogueController, route).guards, [
      'OwnerTagGuard',
    ]);
  }
});
