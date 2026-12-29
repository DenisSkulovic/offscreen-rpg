// The Worker's writer in the end-to-end stack: the development one, which also fails a step that a case
// named in its Story Prompt (`failingPrompt` in `fixtures/stories.ts`). It fails once, as a supplier's
// refusal, so that trying again succeeds; a mark is used by one story, so other cases never see it.
import { script as write } from '@offscreen/infra-development/scripted-model';

export { generation } from '@offscreen/infra-development/scripted-model';

const MARK = /\[fail once: (setup|opening|continuation) [\w-]+\]/;
const failed = new Set<string>();

export function script(wire: Uint8Array): Response {
  const request = new TextDecoder().decode(wire);
  const [mark, step] = MARK.exec(request) ?? [];
  const current =
    ['setup', 'opening'].find((task) => request.includes(`<${task}-task>`)) ??
    'continuation';
  if (mark === undefined || step !== current || failed.has(mark)) {
    return write(wire);
  }
  failed.add(mark);
  return new Response('{"error":{"message":"refused by the case"}}', {
    status: 400,
    headers: { 'content-type': 'application/json' },
  });
}
