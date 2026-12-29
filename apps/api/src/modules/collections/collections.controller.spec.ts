import assert from 'node:assert/strict';
import { test } from 'vitest';
import { CodecBusyError } from '@offscreen/text-versioning';
import {
  declared,
  parameterSchema,
} from '../../../test/fixtures/controller-route.js';
import { operations } from '../../../test/fixtures/controller-replies.js';
import { stub } from '../../../test/fixtures/stub.js';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { CollectionsController } from './collections.controller.js';
import type { CollectionOperations } from './collections.providers.js';

const ID = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const REF = { collectionId: ID, edition: 3 };
// What a query cannot smuggle past the path.
const FORGED = { ref: { collectionId: OTHER, edition: 9 }, documentId: OTHER };

function catalogue() {
  const { calls, reply, later } = operations();
  const controller = new CollectionsController(
    stub<CollectionOperations>({
      listCollections: later('listCollections'),
      previewDocuments: later('previewDocuments'),
      previewDocument: later('previewDocument'),
    }),
  );
  const request = stub<AuthenticatedRequest>({
    user: {
      id: 'user-1',
      name: 'Ada',
      email: 'ada@example.com',
      ownerTag: 't',
      accountTag: 'a',
    },
  });
  const routes = {
    list: () =>
      controller.list(request, {
        usableAsStoryReference: 'true',
        scope: 'mine',
      }),
    documents: () =>
      controller.documents(request, ID, 3, { limit: 2, ...FORGED }),
    document: () =>
      controller.document(
        request,
        { ...REF, documentId: ID },
        { start: 0, ...FORGED },
      ),
  };
  return { routes, calls, reply };
}

test("API-1 API-14 API-20 API-34 each catalogue route calls its operation as the session's user and answers without the result kind", async () => {
  for (const [route, operation, input] of [
    ['list', 'listCollections', { scope: 'mine' }],
    ['documents', 'previewDocuments', { ...FORGED, limit: 2, ref: REF }],
    [
      'document',
      'previewDocument',
      { ...FORGED, start: 0, ref: REF, documentId: ID },
    ],
  ] as const) {
    const { routes, calls, reply } = catalogue();
    reply.value = { kind: 'ok', items: [] };
    assert.deepEqual(await routes[route](), { items: [] }, route);
    assert.deepEqual(calls, [[operation, { userId: 'user-1' }, input]], route);
  }
});

test('API-21 each result that is not ok is its refusal', async () => {
  for (const [route, kind, code] of [
    ['list', 'not_available', 'not_available'],
    ['list', 'invalid_cursor', 'invalid_request'],
    ['documents', 'invalid_cursor', 'invalid_request'],
    ['documents', 'not_available', 'not_available'],
    ['documents', 'invalid_range', 'not_available'],
    ['document', 'invalid_range', 'invalid_request'],
    ['document', 'not_available', 'not_available'],
  ] as const) {
    const { routes, reply } = catalogue();
    reply.value = { kind };
    await assert.rejects(routes[route](), (error) => {
      assert.ok(error instanceof RefusalError);
      assert.equal(error.code, code, `${route} ${kind}`);
      return true;
    });
  }
});

test('API-45 a busy preview reaches the error filter unchanged, which answers it with Retry-After', async () => {
  const busy = new CodecBusyError();
  const controller = new CollectionsController(
    stub<CollectionOperations>({
      previewDocument: () => Promise.reject(busy),
    }),
  );
  const request = stub<AuthenticatedRequest>({
    user: {
      id: 'user-1',
      name: 'Ada',
      email: 'ada@example.com',
      ownerTag: 't',
      accountTag: 'a',
    },
  });
  await assert.rejects(
    controller.document(request, { ...REF, documentId: ID }, {}),
    (error) => error === busy,
  );
});

test('API-14 a document is addressed by a canonical collection, edition and document only', () => {
  const schema = parameterSchema(CollectionsController, 'document', 1);
  const at = { collectionId: ID, edition: '3', documentId: OTHER };
  assert.deepEqual(schema.parse(at), {
    collectionId: ID,
    edition: 3,
    documentId: OTHER,
  });
  for (const patch of [
    { collectionId: 'not-a-uuid' },
    { collectionId: 'AAAAAAAA-1111-4111-8111-111111111111' },
    { edition: '0' },
    { documentId: undefined },
  ]) {
    assert.equal(schema.safeParse({ ...at, ...patch }).success, false);
  }
});

test('API-23 API-35 every catalogue route requires the owner tag and keeps its answer private', () => {
  for (const route of ['list', 'documents', 'document']) {
    assert.deepEqual(
      declared(CollectionsController, route),
      {
        status: undefined,
        headers: { 'Cache-Control': 'private, no-store' },
        guards: ['OwnerTagGuard'],
      },
      route,
    );
  }
});
