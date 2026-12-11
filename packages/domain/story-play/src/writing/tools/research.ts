import { z } from 'zod';
import {
  bindLocalTool,
  LocalToolRefusal,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import {
  documentHistory,
  type DocumentHistoryResult,
  type EditionRef,
} from '@offscreen/document-collections';
import type { Db } from '@offscreen/db';
import type { Fence } from '../attempts/fence.js';
import type { Invocation } from '../tool-effects/records.js';
import type { ReadFence } from '../attempts/read-fence.js';
import { refuseRead, settleRead } from '../tool-effects/settle-read.js';
import { invocationOf, refusing, requireEffectKey } from './workspace.js';
import { WRITER_POLICY } from '../policy.js';
import { searchOutputSchema, type SearchOutput } from '../retrieval/search.js';

/** The search and history reads over the story's base edition and working overlay. */
export interface ResearchHost {
  /** Settled: the effect is recorded before the result is returned. */
  search(
    input: {
      query: string;
      mode: 'content' | 'metadata';
      limit: number;
      cursor?: string;
    },
    signal: AbortSignal,
    invocation: Invocation,
  ): Promise<SearchOutput>;
  /** Settled, like `search`. */
  history(
    input: { documentId: string; beforeEdition?: number; limit: number },
    signal: AbortSignal,
    invocation: Invocation,
  ): Promise<HistoryOutput>;
}

const historyOutputSchema = z.object({
  versions: z.array(
    z.object({
      versionId: z.string(),
      fromEdition: z.number(),
      toEdition: z.number().nullable(),
      path: z.string(),
      title: z.string(),
    }),
  ),
  nextBeforeEdition: z.number().optional(),
});
export type HistoryOutput = z.infer<typeof historyOutputSchema>;

/** The `document_history` read over the base edition, settled as one effect. It serves no body. */
export function createSettledHistory(o: {
  readonly db: Db;
  readonly edition: EditionRef;
  readonly storyId: string;
  readonly fence: Fence;
  readonly readFence: ReadFence;
}): ResearchHost['history'] {
  return async (query, signal, invocation) => {
    const effect = {
      db: o.db,
      storyId: o.storyId,
      fence: o.fence,
      invocation,
      signal,
    };
    let result: DocumentHistoryResult;
    try {
      result = await documentHistory(o.db, o.edition, query.documentId, {
        authorize: async (tx) => {
          await o.readFence(tx);
        },
        limit: query.limit,
        ...(query.beforeEdition === undefined
          ? {}
          : { beforeEdition: query.beforeEdition }),
      });
    } catch (error) {
      return refuseRead(effect, error);
    }
    if (result.kind !== 'ok') {
      return refuseRead(
        effect,
        new LocalToolRefusal('recoverable', result.kind),
      );
    }
    return settleRead<HistoryOutput>(
      effect,
      {
        schema: historyOutputSchema,
        maxBytes: WRITER_POLICY.toolOutputBytes.document_history,
      },
      {
        output: {
          versions: result.versions.map((v) => ({ ...v })),
          ...(result.nextBeforeEdition === undefined
            ? {}
            : { nextBeforeEdition: result.nextBeforeEdition }),
        },
        served: [],
        sources: [],
      },
      { versions: [] },
    );
  };
}

/** `search_documents` and `document_history` as strict read tools (PD-12). */
export function bindResearchTools(host: ResearchHost): LocalToolBinding[] {
  const search = bindLocalTool(
    {
      name: 'search_documents',
      description:
        'Ranked search over the story documents. mode content searches text, metadata searches titles and paths.',
      kind: 'read',
      inputSchema: z.strictObject({
        query: z.string().min(1).max(1000),
        mode: z.enum(['content', 'metadata']).optional(),
        limit: z.number().int().min(1).max(50).optional(),
        cursor: z.string().max(4096).optional(),
      }),
      outputSchema: searchOutputSchema,
      maxInputBytes: 8192,
      maxOutputBytes: WRITER_POLICY.toolOutputBytes.search_documents,
    },
    (input, signal, observe, context) =>
      refusing(() =>
        host.search(
          {
            query: input.query,
            mode: input.mode ?? 'content',
            limit: input.limit ?? 20,
            ...(input.cursor === undefined ? {} : { cursor: input.cursor }),
          },
          signal,
          invocationOf(
            'search_documents',
            input,
            requireEffectKey(context?.effectKey),
            observe,
          ),
        ),
      ),
  );
  const history = bindLocalTool(
    {
      name: 'document_history',
      description: 'The earlier versions of one document, newest first.',
      kind: 'read',
      inputSchema: z.strictObject({
        documentId: z.string().max(64),
        beforeEdition: z.number().int().min(1).optional(),
        limit: z.number().int().min(1).max(50).optional(),
      }),
      outputSchema: historyOutputSchema,
      maxInputBytes: 4096,
      maxOutputBytes: WRITER_POLICY.toolOutputBytes.document_history,
    },
    (input, signal, observe, context) =>
      refusing(() =>
        host.history(
          {
            documentId: input.documentId,
            limit: input.limit ?? 20,
            ...(input.beforeEdition === undefined
              ? {}
              : { beforeEdition: input.beforeEdition }),
          },
          signal,
          invocationOf(
            'document_history',
            input,
            requireEffectKey(context?.effectKey),
            observe,
          ),
        ),
      ),
  );
  return [search, history];
}
