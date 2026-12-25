// Worker-thread side of `boundedMatch`: one regular expression, one body at a time. The
// JavaScript matcher is `extractLines`, so semantics are identical to the main thread. A
// catastrophic pattern only ever blocks this thread; the owner terminates it.
import { parentPort } from 'node:worker_threads';
import { extractLines } from '../../lines/lines.rules.js';
import type { LineBounds } from '../../lines/lines.rules.js';

export type WorkerRequest =
  | { readonly type: 'init'; readonly source: string; readonly flags: string }
  | {
      readonly type: 'body';
      readonly id: number;
      readonly text: string;
      readonly bounds: LineBounds;
    };

if (parentPort === null) {
  throw new Error('match-worker must run in a worker thread');
}
const port = parentPort;
let regex: RegExp | undefined;

port.on('message', (message: WorkerRequest) => {
  if (message.type === 'init') {
    regex = new RegExp(message.source, message.flags);
    return;
  }
  if (regex === undefined) {
    throw new Error('match-worker used before init');
  }
  port.postMessage({
    id: message.id,
    ...extractLines(message.text, regex, message.bounds),
  });
});
