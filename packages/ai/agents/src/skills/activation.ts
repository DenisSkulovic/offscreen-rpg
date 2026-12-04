// Trusted skill-control tools (SKL §6): load_skill_v1 and read_skill_resource_v1.
// Node-side only; never imported from src/turn/**. Both are local disclosure operations bound with
// bindLocalTool: no tool exposure changes, no grants. Allowed-tools metadata stays inert text.
import { z } from 'zod';
import { bindLocalTool, LocalToolRefusal, type LocalToolBinding } from '../tools/local-tool.js';
import { SKILL_CONTROL_TOOLS } from '../turn/control-tools.js';
import type { SkillArtifactSource, SkillRef, SkillSummary } from './bundle.js';

// Plain JSON-shaped copy of a ref for tool output.
const plain = (ref: SkillRef): { name: string; digest: string } => ({ name: ref.name, digest: ref.digest });

const [LOAD_SKILL, READ_SKILL_RESOURCE] = SKILL_CONTROL_TOOLS;

export const SKILL_ACTIVATION_LIMITS = Object.freeze({
  eligibleRefs: 8,
  activeRefs: 2,
  resourceReads: 4,
  resultBytes: 4096,
});

const artifactRefSchema = z.strictObject({ name: z.string().max(64), digest: z.string().regex(/^[0-9a-f]{64}$/) });
const loadInputSchema = z.strictObject({ name: z.string().min(1).max(64) });
const readInputSchema = z.strictObject({ name: z.string().min(1).max(64), path: z.string().min(1).max(256) });
const loadOutputSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('loaded'), ref: artifactRefSchema, text: z.string() }),
  z.strictObject({ kind: z.literal('already_loaded'), ref: artifactRefSchema }),
]);
const readOutputSchema = z.strictObject({
  kind: z.literal('resource'),
  ref: artifactRefSchema,
  path: z.string().max(256),
  digest: z.string().regex(/^[0-9a-f]{64}$/),
  text: z.string(),
});

export interface SkillToolsOptions {
  /** Exact prepared artifacts, resolved only by {name, digest}. */
  source: SkillArtifactSource;
  /** The trusted eligible set (one exact ref per name), already admitted by composition. */
  eligible: readonly SkillRef[];
  /** Smallest applicable encoded-result bound; defaults to the 4 KiB TOOL bound. */
  maxResultBytes?: number;
}

export interface ProposedSkillCall {
  readonly toolName: string;
}
export type SkillPreflightResult =
  | { ok: true }
  | { ok: false; code: 'load-not-singleton' | 'resource-limit' };

/** Turn-local state: create one per turn. Pending is reserved by load and committed only by the context owner. */
export interface SkillTools {
  readonly bindings: readonly [LocalToolBinding, LocalToolBinding];
  /** The only initial model-visible catalog: name and description. */
  summaries(): readonly SkillSummary[];
  /** Whole-batch preflight before any invocation: load must be the only proposal in its batch. */
  preflight(calls: readonly ProposedSkillCall[]): SkillPreflightResult;
  /** Mark a pending ref active once the exact native contribution is committed to the turn's context. */
  commit(name: string): boolean;
  /** Release a pending ref after a failed or cancelled contribution; attempt accounting does not reset. */
  release(name: string): void;
  activeRefs(): readonly SkillRef[];
}

export function skillTools(options: SkillToolsOptions): SkillTools {
  const maxBytes = options.maxResultBytes ?? SKILL_ACTIVATION_LIMITS.resultBytes;
  if (options.eligible.length > SKILL_ACTIVATION_LIMITS.eligibleRefs) throw new Error('too many eligible skills');
  const eligible = new Map<string, SkillRef>();
  for (const ref of options.eligible) {
    if (eligible.has(ref.name)) throw new Error(`duplicate eligible skill: ${ref.name}`);
    if (options.source.resolve(ref) === undefined) throw new Error(`eligible skill unavailable: ${ref.name}`);
    eligible.set(ref.name, ref);
  }
  const active = new Map<string, SkillRef>();
  const pending = new Map<string, SkillRef>();
  let reads = 0;

  const notAvailable = (): never => {
    throw new LocalToolRefusal('recoverable', 'not-available'); // same answer for unknown, hidden and inactive
  };
  const sized = <T>(output: T): T => {
    if (new TextEncoder().encode(JSON.stringify(output)).byteLength > maxBytes) {
      throw new LocalToolRefusal('recoverable', 'too-large'); // refuse, never truncate
    }
    return output;
  };

  const load = bindLocalTool(
    {
      name: LOAD_SKILL,
      description: 'Load an available skill by name before using its procedure.',
      kind: 'read',
      inputSchema: loadInputSchema,
      outputSchema: loadOutputSchema,
      maxOutputBytes: maxBytes,
    },
    async ({ name }) => {
      const ref = eligible.get(name);
      const bundle = ref === undefined ? undefined : options.source.resolve(ref);
      if (ref === undefined || bundle === undefined) return notAvailable();
      if (active.has(name)) return { kind: 'already_loaded' as const, ref: plain(ref) }; // known no-op, no second body
      if (pending.has(name)) throw new LocalToolRefusal('recoverable', 'load-pending'); // never reported as loaded
      if (active.size + pending.size >= SKILL_ACTIVATION_LIMITS.activeRefs) throw new LocalToolRefusal('recoverable', 'skill-limit');
      const result = sized({ kind: 'loaded' as const, ref: plain(ref), text: bundle.instructions });
      pending.set(name, ref); // reserved only after the whole result is proven to fit
      return result;
    },
  );

  const read = bindLocalTool(
    {
      name: READ_SKILL_RESOURCE,
      description: 'Read an included text resource of a skill loaded in a prior step.',
      kind: 'read',
      inputSchema: readInputSchema,
      outputSchema: readOutputSchema,
      maxOutputBytes: maxBytes,
    },
    async ({ name, path }) => {
      const ref = active.get(name); // only committed refs; pending is not active
      const bundle = ref === undefined ? undefined : options.source.resolve(ref);
      if (ref === undefined || bundle === undefined) return notAvailable();
      if (reads >= SKILL_ACTIVATION_LIMITS.resourceReads) throw new LocalToolRefusal('recoverable', 'resource-limit');
      reads += 1; // every attempt on an active skill consumes budget
      const text = bundle.resource(path); // exact included path only; SKILL.md and outside paths are undefined
      if (text === undefined) return notAvailable();
      return sized({ kind: 'resource' as const, ref: plain(ref), path, digest: ref.digest, text });
    },
  );

  const tools: SkillTools = {
    bindings: Object.freeze([load, read] as const),
    summaries: () => [...eligible.values()].flatMap((ref) => options.source.resolve(ref)?.summary ?? []),
    preflight(calls) {
      const loads = calls.filter((call) => call.toolName === LOAD_SKILL).length;
      if (loads > 0 && calls.length > 1) return { ok: false, code: 'load-not-singleton' };
      const reading = calls.filter((call) => call.toolName === READ_SKILL_RESOURCE).length;
      if (reads + reading > SKILL_ACTIVATION_LIMITS.resourceReads) return { ok: false, code: 'resource-limit' };
      return { ok: true };
    },
    commit(name) {
      const ref = pending.get(name);
      if (ref === undefined) return false;
      pending.delete(name);
      active.set(name, ref);
      return true;
    },
    release(name) {
      pending.delete(name);
    },
    activeRefs: () => [...active.values()],
  };
  return Object.freeze(tools);
}
