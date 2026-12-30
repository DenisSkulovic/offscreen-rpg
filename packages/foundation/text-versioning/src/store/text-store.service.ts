import type { Executor, Tx } from '@offscreen/db';
import { calculateDigest } from '../encoding/content.rules.js';
import { CorruptContentError } from '../encoding/encoding.errors.js';
import type { Frame } from '../encoding/frame.types.js';
import type { TextEncodingService } from '../encoding/text-encoding.service.js';
import { decideChain, keepsDelta } from './chain.rules.js';
import { ReadMemoState } from './read-memo.state.js';
import {
  toBasesById,
  toChainsByTarget,
  toErasedRow,
  toStoredRow,
} from './stored-row.mapper.js';
import type { StoredTextRepository } from './stored-text.repository.js';
import { MAX_CHAIN_ROWS } from './store.types.js';
import type {
  ChainRow,
  NewStoredText,
  PreparedText,
  PutResult,
  ReadText,
  StoredBase,
} from './store.types.js';

/**
 * The texts of a scope. Every operation runs on the executor or transaction the caller gives it;
 * the caller holds its lock for the scope (TV-27).
 */
export class TextStoreService {
  constructor(
    private readonly texts: StoredTextRepository,
    private readonly encoding: Pick<
      TextEncodingService,
      'encodeFull' | 'encodeDelta' | 'decodeChain' | 'decodeFrom'
    >,
  ) {}

  /**
   * Encodes `text` with no database work, so callers can run it before their lock. With `base` (the
   * stored text it was edited from, its id and text) a delta is prepared; `putTexts` decides whether
   * to keep it. Throws `RangeError` for text that is not well-formed or is over the text limit.
   */
  async prepareText(
    text: string,
    base?: { readonly id: string; readonly text: string },
  ): Promise<PreparedText> {
    const digest = calculateDigest(text);
    const byteLength = Buffer.byteLength(text, 'utf8');
    const baseDigest =
      base === undefined ? undefined : calculateDigest(base.text);
    if (
      base === undefined ||
      baseDigest === undefined ||
      baseDigest === digest
    ) {
      const full = await this.encoding.encodeFull(text);
      return { text, digest, byteLength, full };
    }
    const delta = await this.encoding.encodeDelta(text, base.text);
    return {
      text,
      digest,
      byteLength,
      base: { id: base.id, digest: baseDigest, delta },
      // A delta under a quarter of the text needs no comparison with the full frame.
      ...(delta.payload.length * 4 >= byteLength
        ? { full: await this.encoding.encodeFull(text) }
        : {}),
    };
  }

  /**
   * Stores the prepared texts in the scope, creating it if needed, and returns the new ids in input
   * order. A prepared delta is kept only when its base is a live text of the scope with the prepared
   * digest and the chain policy admits it (counting dependents added earlier in the call); otherwise
   * the full frame is stored, so a write never fails for physical reasons. In an erased scope every
   * text is stored already erased and `erased` is true.
   */
  async putTexts(
    tx: Tx,
    scopeId: string,
    prepared: readonly PreparedText[],
  ): Promise<PutResult> {
    await this.texts.insertScope(tx, scopeId);
    const erased = await this.texts.isScopeErased(tx, scopeId);
    const stored = erased
      ? prepared.map((item) => toErasedRow(scopeId, item))
      : await this.buildLiveRows(tx, scopeId, prepared);
    if (stored.length > 0) {
      await this.texts.insert(tx, stored);
    }
    return { erased, ids: stored.map((row) => row.id) };
  }

  /** `putTexts` of one text: its new id, or none when the scope is erased. */
  async putText(
    tx: Tx,
    scopeId: string,
    prepared: PreparedText,
  ): Promise<string | undefined> {
    const {
      erased,
      ids: [id],
    } = await this.putTexts(tx, scopeId, [prepared]);
    if (erased) {
      return undefined;
    }
    if (id === undefined) {
      throw new Error('the text store returned no id');
    }
    return id;
  }

  /** Whether the scope is erased; a scope never written is not. */
  async isScopeErased(executor: Executor, scopeId: string): Promise<boolean> {
    return await this.texts.isScopeErased(executor, scopeId);
  }

  /**
   * The live text id of each digest in the scope that has one; when several live texts share a
   * digest, the one stored first.
   */
  async findLiveTextsByDigest(
    executor: Executor,
    scopeId: string,
    digests: readonly string[],
  ): Promise<Map<string, string>> {
    if (digests.length === 0) {
      return new Map();
    }
    const rows = await this.texts.findByDigests(executor, scopeId, digests);
    return new Map(rows.map((row) => [row.digest, row.id]));
  }

  /**
   * The state of each id in the scope, in input order, from one statement. Nothing is
   * reconstructed to look complete: a broken chain is `corrupt` for that id only, and an id of
   * another scope is `missing`. A busy codec (`CodecBusyError`) is transient and propagates.
   */
  async readTexts(
    executor: Executor,
    scopeId: string,
    ids: readonly string[],
  ): Promise<ReadText[]> {
    const wanted = [...new Set(ids)];
    if (wanted.length === 0) {
      return [];
    }
    const rows = await this.texts.findChains(executor, scopeId, {
      ids: wanted,
      maxRows: MAX_CHAIN_ROWS,
    });
    const read = await this.decodeChains(wanted, toChainsByTarget(rows));
    return ids.map((id) => read.get(id) ?? { id, state: 'missing' });
  }

  /** The words of one text, which may be empty; none for any state but `present`. */
  async readText(
    executor: Executor,
    scopeId: string,
    id: string,
  ): Promise<string | undefined> {
    const [read] = await this.readTexts(executor, scopeId, [id]);
    return read?.state === 'present' ? read.text : undefined;
  }

  /**
   * Marks the scope erased, creating it if needed, then removes the frame and base of every live
   * text in it (identity, digest, size, encoding and depth stay). The whole scope goes at once, so
   * no live text keeps an erased base.
   */
  async eraseScope(tx: Tx, scopeId: string): Promise<void> {
    await this.texts.markScopeErased(tx, scopeId);
    await this.texts.removeContent(tx, scopeId);
  }

  /**
   * Erases the chosen texts of the scope; the scope and every other text stay. A text built on a
   * chosen one is first decoded and encoded whole, so a full codec (`CodecBusyError`) changes
   * nothing; a damaged one is left as it is, and reads as `corrupt`. The work is at most the
   * dependents the chain policy admits for each chosen text, and how many are chosen is the
   * caller's choice. An id the scope holds no live text of is passed over.
   */
  async eraseTexts(
    tx: Tx,
    scopeId: string,
    ids: readonly string[],
  ): Promise<void> {
    const chosen = [...new Set(ids)];
    if (chosen.length === 0) {
      return;
    }
    const dependents = await this.texts.findDependents(tx, scopeId, chosen);
    const roots = await this.encodeWhole(tx, scopeId, dependents);
    await this.texts.removeContentOf(tx, scopeId, chosen);
    for (const root of roots) {
      await this.texts.storeAsRoot(tx, scopeId, root);
    }
  }

  /**
   * The full frame of each id that can be read. One chain is loaded and one text encoded at a time;
   * what is held until the writes is one full frame for each, beside the bounded memo.
   */
  private async encodeWhole(
    tx: Tx,
    scopeId: string,
    ids: readonly string[],
  ): Promise<{ readonly id: string; readonly frame: Frame }[]> {
    const memo = new ReadMemoState();
    const encoded: { readonly id: string; readonly frame: Frame }[] = [];
    for (const id of ids) {
      const rows = await this.texts.findChains(tx, scopeId, {
        ids: [id],
        maxRows: MAX_CHAIN_ROWS,
      });
      const read = await this.readOne(id, toChainsByTarget(rows).get(id), memo);
      if (read.text !== undefined) {
        const frame = await this.encoding.encodeFull(read.text);
        encoded.push({ id, frame });
      }
    }
    return encoded;
  }

  private async buildLiveRows(
    tx: Tx,
    scopeId: string,
    prepared: readonly PreparedText[],
  ): Promise<NewStoredText[]> {
    const bases = await this.findBases(tx, scopeId, prepared);
    const rows: NewStoredText[] = [];
    for (const item of prepared) {
      rows.push(await this.buildLiveRow(scopeId, item, bases));
    }
    return rows;
  }

  private async findBases(
    tx: Tx,
    scopeId: string,
    prepared: readonly PreparedText[],
  ): Promise<Map<string, StoredBase>> {
    const ids = [
      ...new Set(prepared.flatMap(({ base }) => (base ? [base.id] : []))),
    ];
    if (ids.length === 0) {
      return new Map();
    }
    return toBasesById(await this.texts.findLiveBases(tx, scopeId, ids));
  }

  /** The prepared delta when it is kept, counted against its base; otherwise a full frame. */
  private async buildLiveRow(
    scopeId: string,
    item: PreparedText,
    bases: Map<string, StoredBase>,
  ): Promise<NewStoredText> {
    const delta = item.base;
    const base = delta && bases.get(delta.id);
    if (delta && keepsDelta(item, base)) {
      bases.set(delta.id, { ...base, liveDependents: base.liveDependents + 1 });
      return toStoredRow(scopeId, item, {
        frame: delta.delta,
        baseId: delta.id,
        depth: base.depth + 1,
        chainBytes: base.chainBytes + delta.delta.payload.length,
      });
    }
    const frame = item.full ?? (await this.encoding.encodeFull(item.text));
    return toStoredRow(scopeId, item, {
      frame,
      baseId: null,
      depth: 0,
      chainBytes: 0,
    });
  }

  /** Short chains first: a longer chain then finds its ancestors already in the memo. */
  private async decodeChains(
    wanted: readonly string[],
    found: ReadonlyMap<string, ChainRow[]>,
  ): Promise<Map<string, ReadText>> {
    const memo = new ReadMemoState();
    const read = new Map<string, ReadText>();
    const byLength = wanted.toSorted(
      (a, b) => (found.get(a)?.length ?? 0) - (found.get(b)?.length ?? 0),
    );
    for (const id of byLength) {
      read.set(id, await this.readOne(id, found.get(id), memo));
    }
    return read;
  }

  private async readOne(
    id: string,
    chain: readonly ChainRow[] | undefined,
    memo: ReadMemoState,
  ): Promise<ReadText> {
    const found = decideChain(id, chain);
    if (typeof found === 'string') {
      return { id, state: found };
    }
    try {
      return { id, state: 'present', text: await this.decode(found, memo) };
    } catch (error) {
      if (!(error instanceof CorruptContentError)) {
        throw error;
      }
      return { id, state: 'corrupt' };
    }
  }

  /** Decodes one chain root first from the deepest ancestor already in the memo. */
  private async decode(
    chain: readonly ChainRow[],
    memo: ReadMemoState,
  ): Promise<string> {
    const pending: ChainRow[] = [];
    let text: string | undefined;
    for (const row of chain.toReversed()) {
      text = memo.find(row.id);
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
          ? await this.encoding.decodeChain([frame], row.digest)
          : await this.encoding.decodeFrom(text, [frame], row.digest);
      memo.set(row.id, text);
    }
    if (text === undefined) {
      throw new CorruptContentError('no frames');
    }
    return text;
  }
}
