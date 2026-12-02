import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  parseMemberMetadata,
  parseMemberPath,
  parseMissionScope,
  parseMutationRequest,
  parseRevisionRef,
} from '../dist/contracts/index.js';
import { captureLibraryValue, LibraryError } from '../dist/server/capture.js';

const scope = {
  ownerId: 'owner',
  campaignId: '00000000-0000-4000-8000-000000000001',
  operationId: '00000000-0000-4000-8000-000000000002',
  missionId: '00000000-0000-4000-8000-000000000003',
};

describe('contract parsers', () => {
  it('rejects unknown fields on MissionScope', () => {
    assert.throws(() => parseMissionScope({ ...scope, extra: true }));
  });

  it('rejects unknown fields on MemberMetadata', () => {
    assert.throws(() =>
      parseMemberMetadata({
        role: 'lore',
        authority: 'canon',
        visibility: 'storyteller-private',
        title: 't',
        provenance: [],
        extra: true,
      }),
    );
  });

  it('rejects decomposed Unicode path (e + combining acute)', () => {
    assert.throws(() => parseMemberPath('lore/cafe\u0301.md'));
  });

  it('rejects lone surrogate in path', () => {
    assert.throws(() => parseMemberPath('lore/\uD800.md'));
  });

  it('rejects lore + canon + player-known metadata triple', () => {
    assert.throws(() =>
      parseMemberMetadata({
        role: 'lore',
        authority: 'canon',
        visibility: 'player-known',
        title: 'Lore',
        provenance: [],
      }),
    );
  });

  it('rejects manifest.json path', () => {
    assert.throws(() => parseMemberPath('manifest.json'));
  });

  it('rejects unsafe generation 1.5', () => {
    assert.throws(() =>
      parseRevisionRef({
        documentId: '00000000-0000-4000-8000-000000000005',
        revisionId: '00000000-0000-4000-8000-00000000000e',
        generation: 1.5,
      }),
    );
  });

  it('rejects unsafe generation above 2**53', () => {
    assert.throws(() =>
      parseRevisionRef({
        documentId: '00000000-0000-4000-8000-000000000005',
        revisionId: '00000000-0000-4000-8000-00000000000e',
        generation: 9007199254740992,
      }),
    );
  });
});

describe('captureLibraryValue', () => {
  it('rejects Proxy without invoking get trap', () => {
    let trapCalls = 0;
    const proxy = new Proxy(
      { a: 1 },
      {
        get() {
          trapCalls += 1;
          return 1;
        },
      },
    );
    assert.throws(() => captureLibraryValue(proxy, 128 * 1024), LibraryError);
    assert.equal(trapCalls, 0);
  });

  it('rejects object with throwing getter without invoking getter', () => {
    let getterCalls = 0;
    const value = {};
    Object.defineProperty(value, 'a', {
      enumerable: true,
      get() {
        getterCalls += 1;
        throw new Error('getter');
      },
    });
    assert.throws(() => captureLibraryValue(value, 128 * 1024), LibraryError);
    assert.equal(getterCalls, 0);
  });

  it('round-trips markdown body containing U+0000', () => {
    const body = 'a\u0000b';
    const captured = captureLibraryValue(body, 128 * 1024);
    assert.equal(captured, body);
  });

  it('parseMutationRequest accepts create-scratch with U+0000 body', () => {
    const body = 'a\u0000b';
    const request = parseMutationRequest({
      invocationId: '00000000-0000-4000-8000-00000000001d',
      expectedFence: 0,
      mutation: { kind: 'create-scratch', title: 'note', body },
    });
    assert.equal(request.mutation.body, body);
  });
});