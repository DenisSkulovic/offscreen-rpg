import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DatabaseTransactionError } from '@offscreen/db';
import { LibraryError } from '@offscreen/library/server';
import { decodeNativeError, nativeErrorCode, nativeDbCategory, nativeCauseChain, MAX_ERROR_CHAIN_DEPTH } from '../test-dist/fixtures/native-errors.js';

const CATEGORIES = ['application', 'commit-unknown', 'lock-timeout', 'serialization', 'deadlock', 'unavailable'];

describe('native-errors decoder (offline)', () => {
  it('direct LibraryError', () => {
    const d = decodeNativeError(new LibraryError('uncertain'));
    assert.deepEqual([d.isLibraryError, d.isDbError, d.libraryCode, d.dbCategory, d.code, d.chainDepth, d.truncated], [true, false, 'uncertain', 'none', 'uncertain', 1, false]);
  });
  for (const cat of CATEGORIES) {
    it(`direct DatabaseTransactionError(${cat}) keeps outer category`, () => {
      const d = decodeNativeError(new DatabaseTransactionError(cat, 'x'));
      assert.equal(d.dbCategory, cat); assert.equal(d.isDbError, true); assert.equal(d.isLibraryError, false);
      assert.equal(d.libraryCode, undefined); assert.equal(d.code, `db:${cat}`); assert.equal(nativeDbCategory(new DatabaseTransactionError(cat, 'x')), cat);
    });
  }
  it('application-wrapped LibraryError: outer category and inner code both visible', () => {
    const e = new DatabaseTransactionError('application', 'wrapped', new LibraryError('conflict'));
    const d = decodeNativeError(e);
    assert.deepEqual([d.dbCategory, d.libraryCode, d.isLibraryError, d.isDbError, d.code, d.chainDepth], ['application', 'conflict', false, true, 'conflict', 2]);
    assert.equal(nativeErrorCode(e), 'conflict');
  });
  it('commit-unknown is NOT mapped to a domain refusal even with a LibraryError cause; public uncertain stays distinct', () => {
    const e = new DatabaseTransactionError('commit-unknown', 'cu', new LibraryError('conflict'));
    const d = decodeNativeError(e);
    assert.equal(d.code, 'db:commit-unknown'); assert.equal(d.dbCategory, 'commit-unknown'); assert.equal(d.libraryCode, 'conflict');
    assert.notEqual(d.code, nativeErrorCode(new LibraryError('uncertain')));
  });
  it('lock-timeout is NOT mapped to a domain refusal', () => {
    const d = decodeNativeError(new DatabaseTransactionError('lock-timeout', 'lt', new LibraryError('limit-exceeded')));
    assert.equal(d.code, 'db:lock-timeout'); assert.equal(d.dbCategory, 'lock-timeout');
  });
  it('cycle in cause chain is bounded and flagged', () => {
    const a = new Error('a'); const b = new Error('b', { cause: a }); a.cause = b;
    const d = decodeNativeError(a);
    assert.equal(d.chainDepth, 2); assert.equal(d.truncated, true); assert.equal(d.code, 'Error');
    assert.equal(nativeCauseChain(a).length, 2);
  });
  it('depth bound: LibraryError beyond the bound is not found', () => {
    let e = new LibraryError('conflict');
    for (let i = 0; i < MAX_ERROR_CHAIN_DEPTH; i += 1) e = new DatabaseTransactionError('application', `w${i}`, e);
    const d = decodeNativeError(e);
    assert.equal(d.chainDepth, MAX_ERROR_CHAIN_DEPTH); assert.equal(d.truncated, true); assert.equal(d.libraryCode, undefined); assert.equal(d.code, 'db:application');
  });
  it('non-Error values', () => {
    for (const v of [undefined, null, 'x', 7, {}, Symbol('s')]) {
      const d = decodeNativeError(v);
      assert.equal(d.code, 'unknown'); assert.equal(d.isDbError, false); assert.equal(d.isLibraryError, false); assert.equal(d.libraryCode, undefined);
    }
  });
  it('plain Error / object with LibraryError shape is not recognized as a class instance', () => {
    const fake = Object.assign(new Error('fake'), { name: 'LibraryError', code: 'conflict' });
    const d = decodeNativeError(fake);
    assert.equal(d.isLibraryError, false); assert.equal(d.libraryCode, undefined); assert.equal(d.code, 'LibraryError');
    const shaped = decodeNativeError(new DatabaseTransactionError('application', 'w', { name: 'LibraryError', code: 'conflict' }));
    assert.equal(shaped.libraryCode, undefined); assert.equal(shaped.code, 'db:application');
    const fakeDb = decodeNativeError({ category: 'commit-unknown', name: 'DatabaseTransactionError' });
    assert.equal(fakeDb.isDbError, false); assert.equal(fakeDb.dbCategory, 'none');
  });
});
