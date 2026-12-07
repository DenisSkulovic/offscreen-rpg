// The test-owned sender of `MODELS_SCRIPT_MODULE`. It records every call and answers a refusal: no
// writer reply is authored, because no admission can reach a send until a test-owned funding seam exists.
import { appendFileSync } from 'node:fs';

export function script(wire: Uint8Array): Response {
  const log = process.env.OFFSCREEN_E2E_MODEL_LOG;
  if (log) appendFileSync(log, `${wire.byteLength}\n`);
  return new Response('{"error":{"message":"no scripted reply"}}', {
    status: 400,
    headers: { 'content-type': 'application/json' },
  });
}
