import { expect, test } from 'vitest';
import { findRecordableText } from './recording.rules.js';

function toBytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

test.each([
  { id: 'an error object', body: 'data: {"error":{"message":"x"}}\n\n' },
  {
    id: 'an error object after an answer, in lines that end in CR LF',
    body: 'data: {"id":"g"}\r\n\r\ndata:{"error":{"code":502}}\r\n\r\n',
  },
  {
    id: 'an error object over two lines of one event',
    body: 'data: {"error":\ndata: {"code":502}}\n\n',
  },
])('MOD-203 an answer with $id is not recorded', ({ body }) => {
  expect(findRecordableText(toBytes(body))).toBeUndefined();
});

test('MOD-203 an answer that is not UTF-8 is not recorded', () => {
  const body = new Uint8Array([...toBytes('data: '), 0xff, 0x0a]);

  expect(findRecordableText(body)).toBeUndefined();
});

test('MOD-203 the word error in the text of an answer is no error', () => {
  const body = 'data: {"choices":[{"delta":{"content":"error"}}]}\n\n';

  expect(findRecordableText(toBytes(body))).toBe(body);
});
