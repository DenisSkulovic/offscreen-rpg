import type { LanguageModelV4CallOptions } from '@ai-sdk/provider';
import { canonicalJson } from './canonical-json.js';
import {
  isToolCallId,
  validateReadArguments,
} from './recipe-contract.js';
import { hasOwnDataValue, isPlainDataObject } from './data.js';
import type {
  PriorToolCall,
  RecipeId,
  WirePhase,
  WireRefusalCode,
} from './wire-types.js';

const textEncoder = new TextEncoder();

const READ_RESULT_MAX_UTF8_BYTES = 8_192;

function utf8ByteLength(value: string): number {
  return textEncoder.encode(value).length;
}

function hasForbiddenPartProviderOptions(value: unknown): boolean {
  if (!isPlainDataObject(value)) {
    return false;
  }
  if (hasOwnDataValue(value, 'providerOptions')) {
    return true;
  }
  return false;
}

function extractUserText(
  content: unknown,
): { ok: true; text: string } | { ok: false; code: WireRefusalCode } {
  if (!Array.isArray(content)) {
    return { ok: false, code: 'prompt-invalid' };
  }
  const parts: string[] = [];
  for (const part of content) {
    if (!isPlainDataObject(part) || part.type !== 'text') {
      return { ok: false, code: 'file-part-refused' };
    }
    if (hasForbiddenPartProviderOptions(part)) {
      return { ok: false, code: 'provider-options-refused' };
    }
    if (typeof part.text !== 'string') {
      return { ok: false, code: 'prompt-invalid' };
    }
    parts.push(part.text);
  }
  if (parts.length === 0) {
    return { ok: false, code: 'prompt-invalid' };
  }
  return { ok: true, text: parts.join('') };
}

type ParsedPrompt = {
  systemText: string;
  userText: string;
  assistantToolCall: {
    toolCallId: string;
    toolName: string;
    inputJson: string;
  } | null;
  toolResultText: string | null;
};

export function parsePrompt(
  prompt: LanguageModelV4CallOptions['prompt'],
  phase: WirePhase,
  recipeId: RecipeId,
): { ok: true; value: ParsedPrompt } | { ok: false; code: WireRefusalCode } {
  if (!Array.isArray(prompt)) {
    return { ok: false, code: 'prompt-invalid' };
  }

  const expectedLength =
    phase === 'tool' ? 2 : recipeId === 'read-then-result.v1' ? 4 : 2;

  if (prompt.length !== expectedLength) {
    return { ok: false, code: 'prompt-invalid' };
  }

  const systemMessage = prompt[0];
  if (
    systemMessage === undefined ||
    systemMessage.role !== 'system' ||
    typeof systemMessage.content !== 'string' ||
    hasForbiddenPartProviderOptions(systemMessage)
  ) {
    return { ok: false, code: 'prompt-invalid' };
  }

  const userMessage = prompt[1];
  if (
    userMessage === undefined ||
    userMessage.role !== 'user' ||
    hasForbiddenPartProviderOptions(userMessage)
  ) {
    return { ok: false, code: 'prompt-invalid' };
  }
  const userText = extractUserText(userMessage.content);
  if (userText.ok === false) {
    return { ok: false, code: userText.code };
  }

  let assistantToolCall: ParsedPrompt['assistantToolCall'] = null;
  let toolResultText: string | null = null;

  if (phase === 'terminal' && recipeId === 'read-then-result.v1') {
    const assistantMessage = prompt[2];
    if (
      assistantMessage === undefined ||
      assistantMessage.role !== 'assistant' ||
      hasForbiddenPartProviderOptions(assistantMessage) ||
      !Array.isArray(assistantMessage.content) ||
      assistantMessage.content.length !== 1
    ) {
      return { ok: false, code: 'prompt-invalid' };
    }
    const callPart = assistantMessage.content[0];
    if (
      !isPlainDataObject(callPart) ||
      callPart.type !== 'tool-call' ||
      hasForbiddenPartProviderOptions(callPart)
    ) {
      return { ok: false, code: 'prompt-invalid' };
    }
    if (callPart.providerExecuted === true) {
      return { ok: false, code: 'provider-executed-refused' };
    }
    if (
      typeof callPart.toolCallId !== 'string' ||
      typeof callPart.toolName !== 'string'
    ) {
      return { ok: false, code: 'prompt-invalid' };
    }
    if (!isToolCallId(callPart.toolCallId)) {
      return { ok: false, code: 'prior-tool-call-invalid' };
    }
    if (callPart.toolName !== 'read_source') {
      return { ok: false, code: 'prior-tool-call-invalid' };
    }
    if (!validateReadArguments(callPart.input)) {
      return { ok: false, code: 'prior-tool-call-invalid' };
    }
    let inputJson: string;
    try {
      inputJson = canonicalJson(callPart.input);
    } catch {
      return { ok: false, code: 'prior-tool-call-invalid' };
    }
    assistantToolCall = {
      toolCallId: callPart.toolCallId,
      toolName: callPart.toolName,
      inputJson,
    };

    const toolMessage = prompt[3];
    if (
      toolMessage === undefined ||
      toolMessage.role !== 'tool' ||
      hasForbiddenPartProviderOptions(toolMessage) ||
      !Array.isArray(toolMessage.content) ||
      toolMessage.content.length !== 1
    ) {
      return { ok: false, code: 'prompt-invalid' };
    }
    const resultPart = toolMessage.content[0];
    if (
      !isPlainDataObject(resultPart) ||
      resultPart.type !== 'tool-result' ||
      hasForbiddenPartProviderOptions(resultPart)
    ) {
      return { ok: false, code: 'prompt-invalid' };
    }
    if (
      resultPart.toolCallId !== assistantToolCall.toolCallId ||
      resultPart.toolName !== assistantToolCall.toolName
    ) {
      return { ok: false, code: 'prior-tool-call-invalid' };
    }
    const output = resultPart.output;
    if (
      !isPlainDataObject(output) ||
      output.type !== 'text' ||
      typeof output.value !== 'string' ||
      hasForbiddenPartProviderOptions(output)
    ) {
      return { ok: false, code: 'prompt-invalid' };
    }
    if (utf8ByteLength(output.value) > READ_RESULT_MAX_UTF8_BYTES) {
      return { ok: false, code: 'prompt-invalid' };
    }
    toolResultText = output.value;
  }

  return {
    ok: true,
    value: {
      systemText: systemMessage.content,
      userText: userText.text,
      assistantToolCall,
      toolResultText,
    },
  };
}

export function validatePriorToolCall(
  priorToolCall: PriorToolCall | null,
  assistantToolCall: ParsedPrompt['assistantToolCall'],
): WireRefusalCode | null {
  if (assistantToolCall === null) {
    if (priorToolCall !== null) {
      return 'prior-tool-call-forbidden';
    }
    return null;
  }
  if (priorToolCall === null) {
    return 'prior-tool-call-required';
  }
  if (!isToolCallId(priorToolCall.id)) {
    return 'prior-tool-call-invalid';
  }
  if (
    priorToolCall.id !== assistantToolCall.toolCallId ||
    priorToolCall.name !== assistantToolCall.toolName ||
    priorToolCall.name !== 'read_source' ||
    priorToolCall.inputJson !== assistantToolCall.inputJson
  ) {
    return 'prior-tool-call-invalid';
  }
  return null;
}

type OpenRouterMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string }
  | {
      role: 'assistant';
      content: null;
      tool_calls: Array<{
        id: string;
        type: 'function';
        function: { name: string; arguments: string };
      }>;
    }
  | { role: 'tool'; tool_call_id: string; content: string };

export function buildMessages(
  parsed: ParsedPrompt,
  phase: WirePhase,
  recipeId: RecipeId,
): OpenRouterMessage[] {
  const messages: OpenRouterMessage[] = [
    { role: 'system', content: parsed.systemText },
    { role: 'user', content: parsed.userText },
  ];
  if (phase === 'terminal' && recipeId === 'read-then-result.v1') {
    const call = parsed.assistantToolCall;
    const result = parsed.toolResultText;
    if (call === null || result === null) {
      throw new Error('unexpected prompt state');
    }
    messages.push({
      role: 'assistant',
      content: null,
      tool_calls: [
        {
          id: call.toolCallId,
          type: 'function',
          function: {
            name: call.toolName,
            arguments: call.inputJson,
          },
        },
      ],
    });
    messages.push({
      role: 'tool',
      tool_call_id: call.toolCallId,
      content: result,
    });
  }
  return messages;
}