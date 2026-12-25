// Native results as the SDK mapper hands them to validation.
import type { ModelMessage } from 'ai';
import type {
  NativeResult,
  NativeToolCall,
} from '../../src/execution/step/step-result.types.js';

export type NativeOk = Extract<NativeResult, { kind: 'ok' }>;

export function native(over: Partial<NativeOk> = {}): NativeOk {
  return {
    kind: 'ok',
    finishReason: 'stop',
    toolCalls: [],
    content: [],
    responseMessages: [],
    quantity: { state: 'known', value: 5 },
    cost: { state: 'absent' },
    cleanup: 'confirmed',
    ...over,
  };
}

export function text(t: string, over: Partial<NativeOk> = {}): NativeOk {
  return native({
    content: [{ type: 'text', text: t }],
    responseMessages: [
      { role: 'assistant', content: [{ type: 'text', text: t }] },
    ],
    ...over,
  });
}

export function call(over: Partial<NativeToolCall> = {}): NativeToolCall {
  return {
    toolCallId: 'c1',
    toolName: 'read',
    input: { id: 'a' },
    ...over,
  };
}

export function part(
  over: Partial<NativeToolCall> = {},
): NativeToolCall & { readonly type: string } {
  return { type: 'tool-call', ...call(over) };
}

/** A response message as a supplier might send it, well formed or not: the rules under test judge it. */
export function responseMessage(fields: object): ModelMessage {
  return Object.assign<ModelMessage, object>(
    { role: 'assistant', content: [] },
    fields,
  );
}

export function reply(...content: unknown[]): ModelMessage[] {
  return [responseMessage({ content })];
}

export function proposal(
  calls: NativeToolCall[] = [call()],
  over: Partial<NativeOk> = {},
): NativeOk {
  return native({
    finishReason: 'tool-calls',
    toolCalls: calls,
    content: calls.map(part),
    responseMessages: reply(...calls.map(part)),
    ...over,
  });
}
