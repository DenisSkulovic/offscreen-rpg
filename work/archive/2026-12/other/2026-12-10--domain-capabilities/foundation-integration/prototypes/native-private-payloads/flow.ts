import { proxyActivities } from '@temporalio/workflow';

// Design-only transport discriminator. No actual provider, game, or money effect.
interface Activities {
  generate(input: string): Promise<string>;
  readDocument(input: string): Promise<string>;
  editDocument(key: string, input: string): Promise<string>;
  readSeal(key: string): Promise<string>;
  finish(input: string): Promise<string>;
  failSafely(input: string): Promise<never>;
}
const a = proxyActivities<Activities>({
  startToCloseTimeout: '8 seconds',
  scheduleToCloseTimeout: '12 seconds',
  retry: { maximumAttempts: 1 },
});
export async function fndProbe(
  input: string,
  key: string,
  mode: 'direct' | 'multi' | 'fail',
): Promise<string> {
  if (mode === 'fail') return a.failSafely(input);
  const first = await a.generate(input);
  if (mode === 'direct') return first;
  const source = await a.readDocument(first);
  let sealed: string;
  try {
    sealed = await a.editDocument(key, source);
  } catch {
    // Never call edit again. Read only the original durable effect receipt.
    sealed = await a.readSeal(key);
  }
  return a.finish(sealed);
}
