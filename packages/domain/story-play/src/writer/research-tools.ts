import { z } from 'zod';
import {
  bindLocalTool,
  LocalToolRefusal,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import type { DocumentHistoryResult } from '@offscreen/document-collections';
import type { Invocation } from '../effects/effects.js';
import { invocationOf, refusing, requireEffectKey } from '../working/tools.js';
import { WRITER_POLICY } from './policy.js';
import { searchOutputSchema, type SearchOutput } from './search-overlay.js';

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
  history(
    input: { documentId: string; beforeEdition?: number; limit: number },
    signal: AbortSignal,
  ): Promise<DocumentHistoryResult>;
}

const refuse = (code: string): never => {
  throw new LocalToolRefusal('recoverable', code);
};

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
      outputSchema: z.object({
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
      }),
      maxInputBytes: 4096,
      maxOutputBytes: WRITER_POLICY.toolOutputBytes.document_history,
    },
    async (input, signal) => {
      const result = await host.history(
        {
          documentId: input.documentId,
          limit: input.limit ?? 20,
          ...(input.beforeEdition === undefined
            ? {}
            : { beforeEdition: input.beforeEdition }),
        },
        signal,
      );
      if (result.kind !== 'ok') return refuse(result.kind);
      return {
        versions: result.versions.map((v) => ({ ...v })),
        ...(result.nextBeforeEdition === undefined
          ? {}
          : { nextBeforeEdition: result.nextBeforeEdition }),
      };
    },
  );
  return [search, history];
}
