// Native results as the SDK mapper hands them to validation.
import type { ModelMessage } from 'ai';
import type {
  NativeResult,
  NativeToolCall,
} from '../../src/execution/step/step-result.types.js';

export type NativeOk = Extract<NativeResult, { kind: 'ok' }>;

export const native = (over: Partial<NativeOk> = {}): NativeOk => ({
  kind: 'ok',
  finishReason: 'stop',
  toolCalls: [],
  content: [],
  responseMessages: [],
  quantity: { state: 'known', value: 5 },
  cost: { state: 'absent' },
  cleanup: 'confirmed',
  ...over,
});

export const text = (t: string, over: Partial<NativeOk> = {}): NativeOk =>
  native({
    content: [{ type: 'text', text: t }],
    responseMessages: [
      { role: 'assistant', content: [{ type: 'text', text: t }] },
    ],
    ...over,
  });

export const call = (over: Partial<NativeToolCall> = {}): NativeToolCall => ({
  toolCallId: 'c1',
  toolName: 'read',
  input: { id: 'a' },
  ...over,
});

export const part = (over: Partial<NativeToolCall> = {}) => ({
  type: 'tool-call',
  ...call(over),
});

/** A response message as a supplier might send it, well formed or not: the rules under test judge it. */
export const responseMessage = (fields: object): ModelMessage =>
  Object.assign<ModelMessage, object>(
    { role: 'assistant', content: [] },
    fields,
  );

export const reply = (...content: unknown[]) => [responseMessage({ content })];

export const proposal = (
  calls: NativeToolCall[] = [call()],
  over: Partial<NativeOk> = {},
): NativeOk =>
  native({
    finishReason: 'tool-calls',
    toolCalls: calls,
    content: calls.map(part),
    responseMessages: reply(...calls.map(part)),
    ...over,
  });
