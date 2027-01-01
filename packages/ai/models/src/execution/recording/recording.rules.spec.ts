import { expect, test } from 'vitest';
import { findRecordableText } from './recording.rules.js';

const DONE = 'data: [DONE]\n\n';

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
  {
    id: 'an event named error whose data has no error member',
    body: 'event: error\ndata: {"code":502}\n\n',
  },
  {
    id: 'an error object on a line that is no data line',
    body: '{"error":{"code":502}}\n\n',
  },
])('MOD-203 an answer with $id is not recorded', ({ body }) => {
  expect(findRecordableText(toBytes(`${body}${DONE}`))).toBeUndefined();
});

test('MOD-203 an answer that is not UTF-8 is not recorded', () => {
  const body = new Uint8Array([
    ...toBytes('data: '),
    0xff,
    ...toBytes(`\n\n${DONE}`),
  ]);

  expect(findRecordableText(body)).toBeUndefined();
});

test('MOD-203 the word error in the text of an answer is no error', () => {
  const body = `data: {"choices":[{"delta":{"content":"error"}}]}\n\n${DONE}`;

  expect(findRecordableText(toBytes(body))).toBe(body);
});

test.each([
  { id: 'is empty', body: '' },
  { id: 'is an error in plain JSON', body: '{"error":{"message":"x"}}' },
  { id: 'is a page', body: '<!doctype html><title>502</title>' },
  { id: 'stops after a frame', body: 'data: {"id":"g"}\n\n' },
  { id: 'stops inside the closing event', body: 'data: [DONE]' },
  { id: 'only speaks of the mark', body: 'data: {"id":"[DONE]"}\n\n' },
])('MOD-203 a body that $id does not end whole', ({ body }) => {
  expect(findRecordableText(toBytes(body))).toBeUndefined();
});
