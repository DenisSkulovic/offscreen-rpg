import { LocalToolRefusal } from '@offscreen/agents/composition';
import {
  boundedMatch,
  grepEdition,
  type BoundedMatchStop,
  type Db,
  type EditionRef,
  type Tx,
} from '@offscreen/document-collections';
import type { Invocation } from '../effects/effects.js';
import {
  GREP_DEADLINE_MS,
  grepRoot,
  type GrepIncomplete,
  type GrepMatch,
  type GrepOutput,
  type GrepRequest,
} from '../working/grep.js';
import type { GrepToolInput } from '../working/tools.js';

/** One searchable mount: `prefix` is its model path (`/story`), `run` searches mount-relative. */
export interface GrepMount {
  readonly prefix: string;
  readonly run: (
    request: GrepRequest,
    signal: AbortSignal,
    deadlineMs: number,
  ) => Promise<GrepOutput>;
}

const compare = (a: string, b: string): number =>
  Buffer.compare(Buffer.from(a), Buffer.from(b));

/**
 * The single `grep` local tool's host over every searchable mount (README "Grep safety"): the
 * path selects one mount or, when absent, all of them under one aggregate deadline; each
 * result keeps its mount prefix, and an incomplete mount makes the whole result incomplete.
 */
export async function grepAcrossMounts(
  mounts: readonly GrepMount[],
  input: GrepToolInput,
  signal: AbortSignal,
  invocation: Invocation,
): Promise<GrepOutput> {
  const modelPath = input.path ?? '';
  const trimmed = modelPath.replace(/\/+$/, '');
  let selected = mounts;
  let rest = '';
  if (trimmed !== '') {
    const mount = mounts.find(
      (m) => trimmed === m.prefix || trimmed.startsWith(`${m.prefix}/`),
    );
    const relative =
      mount === undefined
        ? undefined
        : grepRoot(trimmed.slice(mount.prefix.length));
    if (mount === undefined || relative === undefined) {
      invocation.observe({ kind: 'known-no-effect', reason: 'unknown-mount' });
      throw new LocalToolRefusal('recoverable', 'unknown-mount');
    }
    selected = [mount];
    rest = relative;
  }
  const startedAt = performance.now();
  const maxResults = input.maxResults ?? 100;
  const all: GrepMatch[] = [];
  let incomplete: GrepIncomplete = null;
  for (const mount of selected) {
    const remaining = GREP_DEADLINE_MS - (performance.now() - startedAt);
    if (remaining <= 0) {
      incomplete ??= 'deadline';
      break;
    }
    const out = await mount.run(
      {
        pattern: input.pattern,
        path: rest,
        caseSensitive: input.caseSensitive ?? false,
        contextLines: input.contextLines ?? 0,
        maxResults,
      },
      signal,
      remaining,
    );
    for (const m of out.matches)
      all.push({ ...m, path: `${mount.prefix}/${m.path}` });
    incomplete ??= out.incomplete;
  }
  all.sort((a, b) => compare(a.path, b.path));
  if (all.length > maxResults) {
    all.length = maxResults;
    incomplete ??= 'result-limit';
  }
  return { matches: all, incomplete };
}

type Stop = BoundedMatchStop | 'scan-limit';
const stopOf = (error: unknown): BoundedMatchStop | undefined =>
  (error as { name?: unknown } | null)?.name === 'BoundedMatchStopped'
    ? (error as { reason: BoundedMatchStop }).reason
    : undefined;

/** Read-only grep of one exact edition mount, bounded like the working overlay. */
export function editionGrepMount(options: {
  readonly prefix: string;
  readonly db: Db;
  readonly edition: EditionRef;
  /** The read fence plus the alias being in the attempt's configuration. */
  readonly authorize: (tx: Tx) => Promise<void>;
}): GrepMount {
  return {
    prefix: options.prefix,
    async run(request, signal, deadlineMs) {
      const flags = request.caseSensitive ? 'g' : 'gi';
      const deadlineAt = performance.now() + deadlineMs;
      let matcher;
      try {
        matcher = await boundedMatch({
          source: request.pattern,
          flags,
          deadlineAt,
          signal,
        });
      } catch (error) {
        const reason = stopOf(error);
        if (reason === undefined) throw error;
        return { matches: [], incomplete: reason };
      }
      try {
        const out = await options.db.transaction(
          async (tx) => {
            await options.authorize(tx);
            return grepEdition(tx, options.edition, {
              pattern: request.pattern,
              path: request.path,
              caseSensitive: request.caseSensitive,
              maxTotalMatches: request.maxResults + 1,
              contextLines: request.contextLines,
              maskedDocumentIds: new Set<string>(),
              deadlineAt,
              signal,
              matcher: (text, bounds) => matcher.matchBody(text, bounds),
            });
          },
          { isolationLevel: 'repeatable read', accessMode: 'read only' },
        );
        const stop: Stop | undefined =
          out.incomplete === 'scan-bytes'
            ? 'scan-limit'
            : out.incomplete === 'statement-timeout'
              ? 'deadline'
              : out.incomplete;
        return {
          matches: out.results.flatMap((r) =>
            (r.matches as Omit<GrepMatch, 'path'>[]).map((m) => ({
              ...m,
              path: r.path,
            })),
          ),
          incomplete: stop ?? null,
        };
      } finally {
        await matcher.close();
      }
    },
  };
}

/** Grep of text the host already holds (the active drafts). */
export function textGrepMount(options: {
  readonly prefix: string;
  readonly load: () => Promise<readonly { path: string; text: string }[]>;
}): GrepMount {
  return {
    prefix: options.prefix,
    async run(request, signal, deadlineMs) {
      const flags = request.caseSensitive ? 'g' : 'gi';
      const deadlineAt = performance.now() + deadlineMs;
      let matcher;
      try {
        matcher = await boundedMatch({
          source: request.pattern,
          flags,
          deadlineAt,
          signal,
        });
      } catch (error) {
        const reason = stopOf(error);
        if (reason === undefined) throw error;
        return { matches: [], incomplete: reason };
      }
      const matches: GrepMatch[] = [];
      let incomplete: GrepIncomplete = null;
      try {
        for (const d of await options.load()) {
          if (
            request.path !== '' &&
            d.path !== request.path &&
            !d.path.startsWith(`${request.path}/`)
          )
            continue;
          const out = await matcher.matchBody(d.text, {
            maxTotalMatches: request.maxResults + 1 - matches.length,
            contextLines: request.contextLines,
          });
          for (const m of out.matches)
            matches.push({ ...(m as Omit<GrepMatch, 'path'>), path: d.path });
          if (matches.length > request.maxResults) break;
        }
      } catch (error) {
        const reason = stopOf(error);
        if (reason === undefined) throw error;
        incomplete = reason;
      } finally {
        await matcher.close();
      }
      return { matches, incomplete };
    },
  };
}
