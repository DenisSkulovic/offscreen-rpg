import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  followingTitle,
  promptTitle,
  shownTitle,
} from './story-title.rules.js';

test('STY-6 STY-28 a blank title reads as Untitled story and any other as itself', () => {
  assert.equal(shownTitle(''), 'Untitled story');
  assert.equal(shownTitle(' \n\t '), 'Untitled story');
  assert.equal(shownTitle(' A '), ' A ');
});

test('STY-77 the first words of a Story Prompt are the title, without Markdown marks', () => {
  for (const [prompt, title] of [
    ['A lamp.\n\n  It   burns.', 'A lamp. It burns.'],
    ['## > - **The** `keeper` waits', 'The keeper waits'],
    ['1. __A__ lamp ~~burns~~', 'A lamp burns'],
    ['*Night* falls', 'Night falls'],
    ['-5 degrees', '-5 degrees'],
    ['---\nA\u0000lamp', 'A lamp'],
  ] as const) {
    assert.equal(promptTitle(prompt), title, prompt);
  }
  for (const nothing of ['', ' \n ', '### ** ', '> - ']) {
    assert.equal(promptTitle(nothing), 'Untitled story', nothing);
  }
});

test('STY-68 STY-77 a long prompt is cut after the last whole word within 60 code points, in any language', () => {
  assert.equal(
    promptTitle(`${'word '.repeat(11)}boundary and more`),
    'word '.repeat(11).trim(),
  );
  assert.equal(
    promptTitle(`${'word '.repeat(10)}well-knowledgeable`),
    `${'word '.repeat(10)}well`,
  );
  // No spaces: the words are found by the language's own rules.
  const japanese = promptTitle('灯台守は夜を待っている。'.repeat(20));
  assert.ok(Array.from(japanese).length <= 60);
  assert.ok(Array.from(japanese).length > 50);
  assert.ok('灯台守は夜を待っている。'.repeat(20).startsWith(japanese));
  // One word longer than the limit is cut, and no character is cut in half.
  assert.equal(promptTitle('\u{1D5BA}'.repeat(300)), '\u{1D5BA}'.repeat(60));
});

test('STY-78 a title that came from the prompt follows it, and a chosen one stays', () => {
  const next = (title: string) => followingTitle(title, 'A lamp', 'A bell');
  assert.equal(next('A lamp'), 'A bell');
  assert.equal(next('Untitled story'), 'A bell');
  assert.equal(next('My own'), 'My own');
  assert.equal(followingTitle('A lamp', 'A lamp', '***'), 'Untitled story');
});

test('STY-77 emphasis at the start is left out whole, and an underscore inside a word stays', () => {
  assert.equal(promptTitle('_She_ woke at dawn.'), 'She woke at dawn.');
  assert.equal(
    promptTitle('the snake_case __keeper__'),
    'the snake_case keeper',
  );
});

test('STY-77 a long first word after a quotation mark or a dash is cut, not dropped', () => {
  for (const start of ['"', '\u2014 ']) {
    assert.equal(
      promptTitle(start + 'a'.repeat(70)),
      start + 'a'.repeat(60 - start.length),
    );
  }
});

test('STY-77 a prompt that shows nothing names the story Untitled story', () => {
  for (const nothing of ['\u200b\u200b', '\ufeff \u200d', '\u3164']) {
    assert.equal(promptTitle(nothing), 'Untitled story');
  }
});
