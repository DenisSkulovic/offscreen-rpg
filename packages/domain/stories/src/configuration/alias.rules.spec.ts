import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deriveAlias, slugify } from './alias.rules.js';

test('STY-21 Each reference has a server-chosen, path-safe alias, unique within its revision: a taken alias gets a numeric suffix inside the length limit', () => {
  assert.equal(deriveAlias('The Bell', new Set()), 'the-bell');
  assert.equal(deriveAlias('The Bell', new Set(['the-bell'])), 'the-bell-2');
  assert.equal(
    deriveAlias('The Bell', new Set(['the-bell', 'the-bell-2'])),
    'the-bell-3',
  );
  const long = 'a'.repeat(60);
  const base = deriveAlias(long, new Set());
  const next = deriveAlias(long, new Set([base]));
  assert.equal(next.length, 48);
  assert.ok(next.endsWith('-2'));
});

test('STY-21 alias derivation', () => {
  assert.equal(slugify('The Lost  City!'), 'the-lost-city');
  assert.equal(slugify('!!!'), 'reference');
  assert.equal(slugify('x'.repeat(100)).length, 48);
  assert.match(slugify('Café Noir'), /^[a-z0-9-]{1,48}$/);
  const taken = new Set<string>();
  const a = deriveAlias('Lore', taken);
  taken.add(a);
  const b = deriveAlias('lore', taken);
  taken.add(b);
  const c = deriveAlias('LORE', taken);
  assert.deepEqual([a, b, c], ['lore', 'lore-2', 'lore-3']);
});

test('STY-21 collision suffix keeps the alias within 48 characters', () => {
  const long = 'y'.repeat(60);
  const first = deriveAlias(long, new Set());
  const second = deriveAlias(long, new Set([first]));
  assert.equal(first.length, 48);
  assert.equal(second.length, 48);
  assert.ok(second.endsWith('-2'));
});

test('STY-21 an alias never ends or doubles a hyphen where it was shortened, and does not change what is taken', () => {
  const title = `${'a'.repeat(47)} b`;
  assert.equal(slugify(title), 'a'.repeat(47));
  const taken = new Set([`${'a'.repeat(45)}-bb`]);
  assert.equal(
    deriveAlias(`${'a'.repeat(45)} bb`, taken),
    `${'a'.repeat(45)}-2`,
  );
  assert.equal(taken.size, 1);
});
