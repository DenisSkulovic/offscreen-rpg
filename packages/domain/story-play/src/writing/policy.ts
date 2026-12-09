import {
  assembleModelContext,
  CONTEXT_CAPS,
  type AgentManifest,
  type ContextCaps,
  type ModelContext,
  type TurnLimits,
} from '@offscreen/agents/turn';

export const WRITER_PURPOSES = [
  'initialization',
  'opening',
  'continuation',
] as const;
export type WriterPurpose = (typeof WRITER_PURPOSES)[number];

/** The code-owned writer admission policy (WVW R1-11), beneath the PD-4 ceilings. */
export const WRITER_POLICY = Object.freeze({
  limits: Object.freeze({
    maxSteps: 60,
    maxToolCalls: 120,
  }),
  turn: Object.freeze({
    maxSteps: 60,
    maxToolAttempts: 120,
    maxCallsPerStep: 4,
    /** Bounded by `CONTEXT_CAPS.callInputBytes` (a direct passage rides in `submit_proposal`). */
    maxToolInputBytes: 256 * 1024,
    maxToolResultBytes: 64 * 1024,
    /** Accumulated results stay beneath the `stepBytes` ceiling. */
    maxCumulativeToolResultBytes: 1536 * 1024,
    maxCumulativeInputTokens: 4_000_000,
    maxCumulativeOutputTokens: 262_144,
    /** Reserves the submission input (OD-3). */
    finalOutputTokens: 65_536,
    finalTimeReserveMs: 30_000,
    submissionAttempts: 2,
  }),
  /** Per-binding `maxOutputBytes`. */
  toolOutputBytes: Object.freeze({
    read_file: 64 * 1024,
    list_files: 64 * 1024,
    grep: 64 * 1024,
    list_changes: 128 * 1024,
    search_documents: 64 * 1024,
    document_history: 64 * 1024,
  }),
  /** Per-binding `maxInputBytes` of the write tools (the model sends whole files). */
  toolInputBytes: Object.freeze({
    write_file: 256 * 1024,
    edit_file: 256 * 1024,
    submit_proposal: 256 * 1024,
  }),
  /** Lower-only caps passed to `resolveCaps`. */
  caps: Object.freeze({}) as Partial<ContextCaps>,
  /** The maximum supported prompt inputs. */
  maxProfileBytes: 8 * 1024,
  maxDirectionBytes: 8 * 1024,
  maxAtHand: 20,
});

/** `deadlineAt` is the only caller-supplied value. */
export function writerTurnLimits(deadlineAt: number): TurnLimits {
  return Object.freeze({ deadlineAt, ...WRITER_POLICY.turn });
}

export interface WriterAdmissionInput {
  readonly manifest: AgentManifest;
  readonly instructions: string;
  readonly mission: string;
  readonly direction: string;
}

export type WriterAdmission =
  | { readonly ok: true; readonly context: ModelContext }
  | { readonly ok: false; readonly code: string };

const encoder = new TextEncoder();

/**
 * Context admission of the real manifest: the real descriptor bytes count against the
 * instruction budget (R1-11), then the Agents context assembly runs under the policy caps.
 */
export function admitWriterContext(
  input: WriterAdmissionInput,
): WriterAdmission {
  const descriptorBytes = input.manifest.tools.reduce(
    (sum, tool) => sum + tool.bytes,
    0,
  );
  const caps = { ...CONTEXT_CAPS, ...WRITER_POLICY.caps };
  if (
    encoder.encode(input.instructions).length + descriptorBytes >
    caps.instructionsBytes
  ) {
    return { ok: false, code: 'text-too-large' };
  }
  const result = assembleModelContext({
    instructions: input.instructions,
    mission: input.mission,
    userInput: input.direction,
    overview: [],
    hostProcedures: [],
    historyOmitted: false,
    scopeRef: 'writer',
    completedTurns: [],
    caps: WRITER_POLICY.caps,
  });
  return result.ok
    ? { ok: true, context: result.value }
    : { ok: false, code: result.code };
}
