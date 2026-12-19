// Row helpers for the Story Play native suites: stories are created through the real Stories operation.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { createCollection } from '@offscreen/document-collections';
import type { Db } from '@offscreen/db';
import { createStoryInTransaction } from '@offscreen/stories';
import { createProfile } from '@offscreen/storyteller';
import type { StoryPlayFixture } from './postgres.js';

let n = 0;
export const key = () =>
  `key-${String(++n)}-${Math.random().toString(16).slice(2, 8)}`;

/** Disposable-cluster admin URL; throws if missing. */
export function testAdminUrl(): URL {
  const raw = process.env.DB_TEST_ADMIN_URL;
  assert.ok(raw, 'DB_TEST_ADMIN_URL is required (disposable instance only)');
  return new URL(raw);
}

export async function queryRows<T extends Record<string, unknown>>(
  client: Client,
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  return (await client.query<T>(text, params)).rows;
}

export async function queryOne<T extends Record<string, unknown>>(
  client: Client,
  text: string,
  params: unknown[] = [],
): Promise<T> {
  const row = (await queryRows<T>(client, text, params))[0];
  assert.ok(row, `expected one row: ${text}`);
  return row;
}

/** First element of a non-empty row list from a test query or helper. */
export function headRow<T>(rows: readonly T[], label: string): T {
  const row = rows[0];
  assert.ok(row, label);
  return row;
}

export const alice = { userId: 'alice' };
export const bob = { userId: 'bob' };
export const carol = { userId: 'carol' };

export interface Pin {
  profileId: string;
  revisionId: string;
}

export async function newProfile(db: Db, owner: string): Promise<Pin> {
  const r = await createProfile(db, {
    actorId: owner,
    requestKey: key(),
    content: {
      name: 'Dry wit',
      description: 'A test profile',
      body: 'Narrate plainly.',
      presentation: {},
      skillVersionIds: [],
    },
  });
  assert.equal(r.status, 'applied', JSON.stringify(r));
  assert.ok(r.revisionId);
  return { profileId: r.profileId, revisionId: r.revisionId };
}

/** A source collection a story may reference at edition 0. */
export async function newSource(
  db: Db,
  owner: string,
): Promise<{ collectionId: string; edition: number }> {
  const r = await createCollection(
    db,
    { userId: owner },
    { operationId: randomUUID(), title: 'Lore' },
  );
  assert.equal(r.kind, 'created');
  return { collectionId: r.collectionId, edition: 0 };
}

const everywhere = {
  characters: 'broad',
  places: 'broad',
  groups: 'broad',
  worldElements: 'broad',
  history: 'broad',
} as const;
/** The custom-world default (OD-W6-8a), stated explicitly. */
const creativeSettings = {
  overrides: {},
  invention: everywhere,
  inventionPreset: 'open-world',
  inventionCeiling: everywhere,
} as const;

/** The Stories creation input without its operation id. */
export const storyInput = (pin: Pin, title = 'A story') => ({
  title,
  profile: pin,
  direction: 'Begin at dawn.',
  references: [],
  creativeSettings,
});

/** A story created through Stories, owned by `owner`. */
export async function seedStory(
  fx: StoryPlayFixture,
  options: { owner?: { userId: string } } = {},
): Promise<{ storyId: string }> {
  const owner = options.owner ?? alice;
  const pin = await newProfile(fx.runtime, owner.userId);
  return fx.runtime.transaction(async (tx) => {
    const created = await createStoryInTransaction(tx, owner, {
      ...storyInput(pin),
      operationId: key(),
    });
    assert.equal(created.kind, 'created', JSON.stringify(created));
    return { storyId: created.storyId };
  });
}
