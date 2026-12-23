// The checked input of one Mastra call with its custody (AGT-61, AGT-62).
import { createHash } from 'node:crypto';
import { canonicalJson } from '../canonical-json.mapper.js';
import {
  issuesDetail,
  prevalidateRaw,
  recoverable,
} from './input-check.rules.js';
import type {
  InvocationContext,
  InvocationCustody,
  InvocationResult,
} from './invocation.types.js';
import type { MastraTool } from './mastra-tool.rules.js';
import { MASTRA_TOOL_VERSION } from './workspace-tool.types.js';

export type Checked = Readonly<{
  effective: unknown;
  intentSha256: string;
  custody: (effective: unknown) => InvocationCustody;
}>;

export type InputBounds = Readonly<{
  name: string;
  tool: Pick<MastraTool, 'inputSchema'>;
  maxInputBytes: number;
}>;

const sha256 = (text: string): string =>
  createHash('sha256').update(text, 'utf8').digest('hex');

/** The checked input of one call with its custody, or the refusal that ends it before the provider (AGT-61, AGT-62). */
export function checkInput(
  spec: InputBounds,
  raw: unknown,
  context: InvocationContext,
): Checked | InvocationResult {
  const refused = prevalidateRaw(raw, spec.maxInputBytes, context.signal);
  if (refused !== undefined) {
    return refused;
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return recoverable('invalid-input', 'not-object');
  }
  const rawInputSha256 = sha256(canonicalJson(raw));
  const intentSha256 = sha256(
    canonicalJson({ tool: spec.name, toolVersion: MASTRA_TOOL_VERSION, raw }),
  );
  const custody = (effectiveInput: unknown): InvocationCustody => ({
    rawInputSha256,
    effectiveInput,
    toolVersion: MASTRA_TOOL_VERSION,
    intentSha256,
  });
  const shape = spec.tool.inputSchema.shape;
  const parsed = Object.keys(raw).every((key) => Object.hasOwn(shape, key))
    ? spec.tool.inputSchema.safeParse(raw)
    : undefined;
  if (parsed?.success !== true) {
    const detail =
      parsed === undefined ? 'unknown-key' : issuesDetail(parsed.error.issues);
    return { ...recoverable('invalid-input', detail), custody: custody(null) };
  }
  return { effective: parsed.data, intentSha256, custody };
}
