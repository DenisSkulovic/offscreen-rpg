// Specification: a write needs the file read since its last change (SP-54, SP-70).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { FileReadState } from './file-read.state.js';

const READ = new Date(1000);

it('SP-70 a file never read, or changed since it was read, is read again', () => {
  const state = new FileReadState();
  assert.equal(state.needsReRead('a.md', READ).needsReRead, true);
  state.recordRead('a.md', READ);
  assert.equal(state.needsReRead('a.md', READ).needsReRead, false);
  assert.equal(state.needsReRead('a.md', new Date(1001)).needsReRead, true);
  assert.equal(state.needsReRead('b.md', READ).needsReRead, true);
});

it('SP-70 a cleared record is read again', () => {
  const state = new FileReadState();
  state.recordRead('a.md', READ);
  state.recordRead('b.md', READ);
  state.clearReadRecord('a.md');
  assert.equal(state.getReadRecord('a.md'), undefined);
  assert.equal(state.getReadRecord('b.md')?.modifiedAtRead, READ);
  state.clear();
  assert.equal(state.getReadRecord('b.md'), undefined);
});
