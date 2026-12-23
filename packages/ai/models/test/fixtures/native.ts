// Native results as the SDK mapper hands them to validation.
import type {
  LaneNativeResult,
  LaneToolCall,
} from '../../src/execution/step/step-result.types.js';

export type NativeOk = Extract<
  LaneNativeResult<unknown, unknown>,
  { kind: 'ok' }
>;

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

export const call = (over: Partial<LaneToolCall> = {}): LaneToolCall => ({
  toolCallId: 'c1',
  toolName: 'read',
  input: { id: 'a' },
  ...over,
});

export const part = (over: Partial<LaneToolCall> = {}) => ({
  type: 'tool-call',
  ...call(over),
});

export const reply = (...content: unknown[]) => [
  { role: 'assistant', content },
];

export const proposal = (
  calls: LaneToolCall[] = [call()],
  over: Partial<NativeOk> = {},
): NativeOk =>
  native({
    finishReason: 'tool-calls',
    toolCalls: calls,
    content: calls.map(part),
    responseMessages: reply(...calls.map(part)),
    ...over,
  });
