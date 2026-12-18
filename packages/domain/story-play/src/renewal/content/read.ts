import {
  CorruptContentError,
  decodeChain,
  type ContentEncoding,
  type Frame,
} from '@offscreen/text-versioning';
import { sql } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';

/**
 * What a content id holds (SP-164). An empty text is `present` with `text` ''; an id with no
 * row, a broken chain or a failed digest check is `corrupt`; an erased text is `erased`.
 */
export type StoredText =
  | { readonly state: 'present'; readonly text: string }
  | { readonly state: 'erased' }
  | { readonly state: 'corrupt' };

/** A target plus up to 32 bases, the deepest chain the policy allows. */
const MAX_CHAIN_ROWS = 33;

interface ChainRow extends Record<string, unknown> {
  readonly target: string;
  readonly id: string;
  readonly digest: string;
  readonly base_id: string | null;
  readonly encoding: ContentEncoding;
  readonly payload: Buffer | null;
  readonly erased_at: string | null;
}

/** One recursive statement; every requested id maps to its chain rows, root first. */
async function chains(
  db: Executor,
  storyId: string,
  ids: readonly string[],
): Promise<Map<string, ChainRow[]>> {
  const { rows } = await db.execute<ChainRow>(sql`
    with recursive c(target, id, digest, base_id, encoding, payload, erased_at, lvl) as (
      select t.id, t.id, t.digest, t.base_id, t.encoding, t.payload, t.erased_at, 0
      from story_text t
      where t.story_id = ${storyId} and t.id = any(${sql.param([...ids])}::uuid[])
      union all
      select c.target, t.id, t.digest, t.base_id, t.encoding, t.payload, t.erased_at, c.lvl + 1
      from c join story_text t on t.story_id = ${storyId} and t.id = c.base_id
      where c.lvl < ${MAX_CHAIN_ROWS - 1}
    )
    select target, id, digest, base_id, encoding, payload, erased_at
    from c order by target, lvl desc`);
  const byTarget = new Map<string, ChainRow[]>();
  for (const row of rows) {
    const chain = byTarget.get(row.target);
    if (chain === undefined) {
      byTarget.set(row.target, [row]);
    } else {
      chain.push(row);
    }
  }
  return byTarget;
}

function frames(chain: readonly ChainRow[]): Frame[] {
  if (chain.length > MAX_CHAIN_ROWS || chain[0]?.base_id !== null) {
    throw new CorruptContentError('chain is malformed');
  }
  return chain.map((row) => {
    if (row.erased_at !== null || row.payload === null) {
      throw new CorruptContentError('chain has an erased base');
    }
    return { encoding: row.encoding, payload: row.payload };
  });
}

/**
 * The stored text of each content id of the story. Nothing is reconstructed to look
 * complete: a failure is reported as `corrupt` for that id only. A busy codec
 * (`CodecBusyError`) is transient and propagates.
 */
export async function readTexts(
  db: Executor,
  storyId: string,
  ids: readonly string[],
): Promise<Map<string, StoredText>> {
  const wanted = [...new Set(ids)];
  const result = new Map<string, StoredText>();
  if (wanted.length === 0) {
    return result;
  }
  const found = await chains(db, storyId, wanted);
  for (const id of wanted) {
    const chain = found.get(id) ?? [];
    const target = chain.at(-1);
    if (target?.id !== id) {
      result.set(id, { state: 'corrupt' });
    } else if (target.erased_at !== null) {
      result.set(id, { state: 'erased' });
    } else {
      try {
        result.set(id, {
          state: 'present',
          text: await decodeChain(frames(chain), target.digest),
        });
      } catch (error) {
        if (!(error instanceof CorruptContentError)) {
          throw error;
        }
        result.set(id, { state: 'corrupt' });
      }
    }
  }
  return result;
}
