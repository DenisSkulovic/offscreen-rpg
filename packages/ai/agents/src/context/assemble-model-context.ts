// Pure, Workflow-safe native model-context assembly (CTX-D01 §4, G-CTX-01..05).
// Output is native `instructions` + `ModelMessage[]`; every input is validated and copied,
// never mutated; over-cap or malformed input is refused, never truncated or sanitized.
import type { ModelMessage } from 'ai';
import {
  activeWindow,
  guarded,
  normalizeActive,
  refuse,
  resolveCaps,
  utf8Bytes,
  type ContextCaps,
  type ContextResult,
} from './message-window.js';

export type ModelContextInput = Readonly<{
  /** Trusted host instructions (never user text). */
  instructions: string;
  mission: string;
  userInput: string;
  /** Authorized, already-projected overview strings in deterministic order. */
  overview: readonly string[];
  /** Host-pinned approved procedure bodies (labeled data in the user message). */
  hostProcedures: readonly string[];
  /** Accepted assistant/tool messages of the active task so far (after the user message). */
  activeMessages?: readonly ModelMessage[];
  /** Lower-only cap overrides (the fixture defaults are the ceiling). */
  caps?: Partial<ContextCaps>;
}>;

export type ModelContext = Readonly<{
  instructions: string;
  messages: ModelMessage[];
}>;

export function assembleModelContext(
  input: ModelContextInput,
): ContextResult<ModelContext> {
  return guarded(() => {
    if (typeof input !== 'object' || input === null) {
      return refuse('invalid-input');
    }
    const caps = resolveCaps(input.caps);
    const { instructions, mission, userInput, overview, hostProcedures } =
      input;
    if (
      typeof instructions !== 'string' ||
      instructions.length === 0 ||
      typeof mission !== 'string' ||
      mission.length === 0 ||
      typeof userInput !== 'string'
    ) {
      return refuse('invalid-input');
    }
    if (
      !Array.isArray(overview) ||
      overview.length > caps.overviewItems ||
      !Array.isArray(hostProcedures) ||
      hostProcedures.length > caps.procedureItems
    ) {
      return refuse('invalid-input');
    }

    const sum = (items: readonly unknown[], limit: number): number => {
      let total = 0;
      for (const item of items) {
        total += utf8Bytes(item as string, limit);
      }
      return total;
    };
    if (
      sum([instructions, ...hostProcedures], caps.instructionsBytes) >
      caps.instructionsBytes
    ) {
      return refuse('text-too-large');
    }
    if (
      sum([mission, userInput], caps.missionInputBytes) > caps.missionInputBytes
    ) {
      return refuse('text-too-large');
    }
    if (sum(overview, caps.overviewBytes) > caps.overviewBytes) {
      return refuse('text-too-large');
    }

    const active =
      input.activeMessages === undefined
        ? []
        : normalizeActive(input.activeMessages, caps);
    const wrapper: ModelMessage = {
      role: 'user',
      content: JSON.stringify({
        mission,
        input: userInput,
        environment: [...overview],
        approvedProcedures: [...hostProcedures],
      }),
    };
    return {
      instructions,
      messages: activeWindow(instructions, wrapper, active, caps),
    };
  });
}
