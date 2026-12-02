import { canonicalJson } from '../../requests/canonical-json.js';
import { isPlainDataObject as isPlainObject } from '../../requests/data.js';
import {
  isToolCallId,
  validateReadArguments,
} from '../../requests/recipe-contract.js';
import { parseBoundedJson } from './decimal.js';
import type { StoredResultContent, WirePhase } from './observation.js';

const textEncoder = new TextEncoder();

export const MAX_TOOL_ARGS_UTF8_BYTES = 1024;
export const MAX_TERMINAL_UTF8_BYTES = 8192;

function utf8ByteLength(value: string): number {
  return textEncoder.encode(value).length;
}

export function validateTerminalSchema(value: unknown): boolean {
  if (!isPlainObject(value)) {
    return false;
  }
  const keys = Object.keys(value);
  if (keys.length !== 1 || !Object.hasOwn(value, 'answer')) {
    return false;
  }
  return typeof value.answer === 'string';
}

export type ContentParseResult =
  | {
      kind: 'valid';
      phase: WirePhase;
      content: StoredResultContent;
      finishReason: 'stop' | 'tool-calls';
    }
  | { kind: 'invalid' };

export function parseStoredContent(
  root: Record<string, unknown>,
  expectedPhase: WirePhase,
): ContentParseResult {
  if (!Array.isArray(root.choices) || root.choices.length !== 1) {
    return { kind: 'invalid' };
  }
  const choice = root.choices[0];
  if (!isPlainObject(choice)) {
    return { kind: 'invalid' };
  }

  const finishReason = choice.finish_reason;
  if (typeof finishReason !== 'string') {
    return { kind: 'invalid' };
  }

  if (!isPlainObject(choice.message)) {
    return { kind: 'invalid' };
  }
  const message = choice.message;

  if (
    Object.hasOwn(message, 'refusal') &&
    message.refusal !== null &&
    message.refusal !== undefined &&
    message.refusal !== ''
  ) {
    return { kind: 'invalid' };
  }

  if (expectedPhase === 'tool') {
    if (finishReason !== 'tool_calls') {
      return { kind: 'invalid' };
    }
    if (
      Object.hasOwn(message, 'content') &&
      message.content !== null &&
      message.content !== undefined &&
      message.content !== ''
    ) {
      return { kind: 'invalid' };
    }
    if (!Array.isArray(message.tool_calls) || message.tool_calls.length !== 1) {
      return { kind: 'invalid' };
    }
    const toolCall = message.tool_calls[0];
    if (!isPlainObject(toolCall)) {
      return { kind: 'invalid' };
    }
    if (toolCall.type !== 'function' || !isPlainObject(toolCall.function)) {
      return { kind: 'invalid' };
    }
    if (!isToolCallId(toolCall.id) || typeof toolCall.id !== 'string') {
      return { kind: 'invalid' };
    }
    const toolCallId = toolCall.id;
    if (toolCall.function.name !== 'read_source') {
      return { kind: 'invalid' };
    }
    if (typeof toolCall.function.arguments !== 'string') {
      return { kind: 'invalid' };
    }
    if (utf8ByteLength(toolCall.function.arguments) > MAX_TOOL_ARGS_UTF8_BYTES) {
      return { kind: 'invalid' };
    }
    let parsedArgs: unknown;
    try {
      parsedArgs = parseBoundedJson(toolCall.function.arguments).value;
    } catch {
      return { kind: 'invalid' };
    }
    if (!validateReadArguments(parsedArgs)) {
      return { kind: 'invalid' };
    }
    let canonicalArgs: string;
    try {
      canonicalArgs = canonicalJson(parsedArgs);
    } catch {
      return { kind: 'invalid' };
    }
    if (utf8ByteLength(canonicalArgs) > MAX_TOOL_ARGS_UTF8_BYTES) {
      return { kind: 'invalid' };
    }
    return {
      kind: 'valid',
      phase: 'tool',
      content: {
        type: 'tool-call',
        toolCallId,
        toolName: 'read_source',
        input: canonicalArgs,
      },
      finishReason: 'tool-calls',
    };
  }

  if (expectedPhase === 'terminal') {
    if (finishReason !== 'stop') {
      return { kind: 'invalid' };
    }
    if (Array.isArray(message.tool_calls) && message.tool_calls.length > 0) {
      return { kind: 'invalid' };
    }
    if (typeof message.content !== 'string') {
      return { kind: 'invalid' };
    }
    if (utf8ByteLength(message.content) > MAX_TERMINAL_UTF8_BYTES) {
      return { kind: 'invalid' };
    }
    let parsedContent: unknown;
    try {
      parsedContent = parseBoundedJson(message.content).value;
    } catch {
      return { kind: 'invalid' };
    }
    if (!validateTerminalSchema(parsedContent)) {
      return { kind: 'invalid' };
    }
    let canonicalText: string;
    try {
      canonicalText = canonicalJson(parsedContent);
    } catch {
      return { kind: 'invalid' };
    }
    if (utf8ByteLength(canonicalText) > MAX_TERMINAL_UTF8_BYTES) {
      return { kind: 'invalid' };
    }
    return {
      kind: 'valid',
      content: { type: 'text', text: canonicalText },
      phase: 'terminal',
      finishReason: 'stop',
    };
  }

  return { kind: 'invalid' };
}