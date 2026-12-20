import type { Executor } from '@offscreen/db';
import { sql } from 'drizzle-orm';
import { drizzleOf } from './drizzle.js';
import {
  CorruptContentError,
  decodeChain,
  decodeFrom,
  type ContentEncoding,
} from '../index.js';

/** What a stored text id holds; an empty text is `present` with `text` ''. */
export interface ReadText {
  readonly id: string;
  readonly state: 'present' | 'erased' | 'missing' | 'corrupt';
  readonly text?: string;
}

/** A target plus up to 32 bases, the deepest chain the policy has ever allowed. */
const MAX_CHAIN_ROWS = 33;
/** Decoded-text memo bound per `readTexts` call. */
const MEMO_BYTES = 64 * 1024 * 1024;

interface ChainRow extends Record<string, unknown> {
  readonly target: string;
  readonly id: string;
  readonly digest: string;
  readonly base_id: string | null;
  readonly encoding: ContentEncoding;
  readonly payload: Buffer | null;
  readonly erased_at: string | null;
}

/** Decoded texts keyed by row id, oldest evicted first once over the byte bound. */
class TextMemo {
  private readonly entries = new Map<string, string>();
  private bytes = 0;

  get(id: string): string | undefined {
    return this.entries.get(id);
  }

  set(id: string, text: string): void {
    if (this.entries.has(id)) {
      return;
    }
    this.entries.set(id, text);
    this.bytes += Buffer.byteLength(text);
    for (const [oldest, oldestText] of this.entries) {
      if (this.bytes <= MEMO_BYTES || this.entries.size === 1) {
        break;
      }
      this.entries.delete(oldest);
      this.bytes -= Buffer.byteLength(oldestText);
    }
  }
}

/** One recursive statement; every found id maps to its chain rows, root first. */
async function chains(
  executor: Executor,
  scopeId: string,
  ids: readonly string[],
): Promise<Map<string, ChainRow[]>> {
  const { rows } = await drizzleOf(executor).execute<ChainRow>(sql`
    with recursive c(target, id, digest, base_id, encoding, payload, erased_at, lvl) as (
      select t.id, t.id, t.digest, t.base_id, t.encoding, t.payload, t.erased_at, 0
      from stored_text t
      where t.scope_id = ${scopeId} and t.id = any(${sql.param([...ids])}::uuid[])
      union all
      select c.target, t.id, t.digest, t.base_id, t.encoding, t.payload, t.erased_at, c.lvl + 1
      from c join stored_text t on t.scope_id = ${scopeId} and t.id = c.base_id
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

/** Decodes one chain root first from the deepest ancestor already in the memo. */
async function decode(
  chain: readonly ChainRow[],
  memo: TextMemo,
): Promise<string> {
  const pending: ChainRow[] = [];
  let text: string | undefined;
  for (const row of chain.toReversed()) {
    text = memo.get(row.id);
    if (text !== undefined) {
      break;
    }
    pending.push(row);
  }
  for (const row of pending.toReversed()) {
    if (row.erased_at !== null || row.payload === null) {
      throw new CorruptContentError('chain has an erased base');
    }
    const frame = { encoding: row.encoding, payload: row.payload };
    text =
      text === undefined
        ? await decodeChain([frame], row.digest)
        : await decodeFrom(text, [frame], row.digest);
    memo.set(row.id, text);
  }
  if (text === undefined) {
    throw new CorruptContentError('no frames');
  }
  return text;
}

async function textOf(
  id: string,
  chain: readonly ChainRow[] | undefined,
  memo: TextMemo,
): Promise<ReadText> {
  const target = chain?.at(-1);
  if (chain === undefined || target?.id !== id) {
    return { id, state: 'missing' };
  }
  if (target.erased_at !== null) {
    return { id, state: 'erased' };
  }
  // The walk stops at 33 rows, so a longer chain ends in a row that still names a base.
  if (chain[0]?.base_id !== null) {
    return { id, state: 'corrupt' };
  }
  try {
    return { id, state: 'present', text: await decode(chain, memo) };
  } catch (error) {
    if (!(error instanceof CorruptContentError)) {
      throw error;
    }
    return { id, state: 'corrupt' };
  }
}

/**
 * The state of each id in the scope, in input order, from one statement. Nothing is
 * reconstructed to look complete: a broken chain is `corrupt` for that id only, and an id of
 * another scope is `missing`. A busy codec (`CodecBusyError`) is transient and propagates.
 */
export async function readTexts(
  executor: Executor,
  scopeId: string,
  ids: readonly string[],
): Promise<ReadText[]> {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) {
    return [];
  }
  const found = await chains(executor, scopeId, wanted);
  // Short chains first: a longer chain then finds its ancestors already in the memo.
  const memo = new TextMemo();
  const read = new Map<string, ReadText>();
  const byLength = wanted.toSorted(
    (a, b) => (found.get(a)?.length ?? 0) - (found.get(b)?.length ?? 0),
  );
  for (const id of byLength) {
    read.set(id, await textOf(id, found.get(id), memo));
  }
  return ids.map((id) => read.get(id) ?? { id, state: 'missing' });
}
