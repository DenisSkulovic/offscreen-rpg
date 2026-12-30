import type { Executor, Tx } from '@offscreen/db';
import { sql } from 'drizzle-orm';
import type { Frame } from '../encoding/frame.types.js';
import { storedText } from './stored-text.table.js';
import type {
  ChainRow,
  NewStoredText,
  StoredBaseRow,
  StoredDigestRow,
} from './store.types.js';

/** Every statement on `text_scope` and `stored_text`, on the caller's executor or transaction. */
export class StoredTextRepository {
  async insertScope(tx: Tx, scopeId: string): Promise<void> {
    await tx.execute(
      sql`
        INSERT INTO
          text_scope (id)
        VALUES
          (${scopeId})
        ON CONFLICT DO NOTHING
      `,
    );
  }

  /** Whether the scope is erased; a scope never written is not. */
  async isScopeErased(executor: Executor, scopeId: string): Promise<boolean> {
    const { rows } = await executor.execute<{ readonly erased: boolean }>(
      sql`
        SELECT
          erased_at IS NOT NULL AS erased
        FROM
          text_scope
        WHERE
          id = ${scopeId}
      `,
    );
    return rows[0]?.erased ?? false;
  }

  /** Marks the scope erased, creating it if needed. */
  async markScopeErased(tx: Tx, scopeId: string): Promise<void> {
    await tx.execute(sql`
    INSERT INTO
      text_scope (id, erased_at)
    VALUES
      (${scopeId}, now())
    ON CONFLICT (id) DO UPDATE
    SET
      erased_at = excluded.erased_at
    WHERE
      text_scope.erased_at IS NULL
  `);
  }

  /** Removes the frame and base of every live text of the scope. */
  async removeContent(tx: Tx, scopeId: string): Promise<void> {
    await tx.execute(sql`
    UPDATE stored_text
    SET
      payload = NULL,
      base_id = NULL,
      erased_at = now()
    WHERE
      scope_id = ${scopeId}
      AND erased_at IS NULL
  `);
  }

  /**
   * The live texts that stand on one of the live texts `ids` and are not among them: at most the
   * dependents the chain policy admits for each.
   */
  async findDependents(
    tx: Tx,
    scopeId: string,
    ids: readonly string[],
  ): Promise<string[]> {
    const { rows } = await tx.execute<{ readonly id: string }>(sql`
      SELECT
        dependent.id
      FROM
        stored_text AS dependent
        INNER JOIN stored_text AS base ON base.scope_id = dependent.scope_id
        AND base.id = dependent.base_id
      WHERE
        dependent.scope_id = ${scopeId}
        AND dependent.base_id = any (${sql.param(ids)}::uuid[])
        AND dependent.erased_at IS NULL
        AND base.erased_at IS NULL
        AND NOT dependent.id = any (${sql.param(ids)}::uuid[])
    `);
    return rows.map((row) => row.id);
  }

  /** Removes the frame and base of the live texts of the scope among `ids`. */
  async removeContentOf(
    tx: Tx,
    scopeId: string,
    ids: readonly string[],
  ): Promise<void> {
    await tx.execute(sql`
    UPDATE stored_text
    SET
      payload = NULL,
      base_id = NULL,
      erased_at = now()
    WHERE
      scope_id = ${scopeId}
      AND id = any (${sql.param(ids)}::uuid[])
      AND erased_at IS NULL
  `);
  }

  /**
   * Keeps a text whose base was erased in this transaction whole, under the same id: a root, so its
   * chain holds nothing erased (TV-85).
   */
  async storeAsRoot(
    tx: Tx,
    scopeId: string,
    { id, frame }: { readonly id: string; readonly frame: Frame },
  ): Promise<void> {
    await tx.execute(sql`
    UPDATE stored_text
    SET
      encoding = ${frame.encoding},
      payload = ${frame.payload},
      base_id = NULL,
      depth = 0,
      chain_bytes = 0
    WHERE
      scope_id = ${scopeId}
      AND id = ${id}
  `);
  }

  /** The earliest stored live text of each digest (by creation, then id). */
  async findByDigests(
    executor: Executor,
    scopeId: string,
    digests: readonly string[],
  ): Promise<StoredDigestRow[]> {
    const { rows } = await executor.execute<StoredDigestRow>(sql`
    SELECT DISTINCT
      ON (digest) digest,
      id
    FROM
      stored_text
    WHERE
      scope_id = ${scopeId}
      AND erased_at IS NULL
      AND digest = any (${sql.param([...digests])}::text[])
    ORDER BY
      digest,
      created_at,
      id
  `);
    return rows;
  }

  /**
   * The live texts of the scope among `ids`, with their live dependents. No row lock: the caller's
   * lock serializes every writer and eraser of the scope.
   */
  async findLiveBases(
    tx: Tx,
    scopeId: string,
    ids: readonly string[],
  ): Promise<StoredBaseRow[]> {
    const { rows } = await tx.execute<StoredBaseRow>(sql`
      SELECT
        base.id,
        base.digest,
        base.depth,
        base.chain_bytes,
        (
          SELECT
            count(*)
          FROM
            stored_text AS dependent
          WHERE
            dependent.scope_id = base.scope_id
            AND dependent.base_id = base.id
            AND dependent.erased_at IS NULL
        ) AS live_dependents
      FROM
        stored_text AS base
      WHERE
        base.scope_id = ${scopeId}
        AND base.erased_at IS NULL
        AND base.id = any (${sql.param(ids)}::uuid[])
    `);
    return rows;
  }

  /** One recursive statement: the chain rows of each found id up to `maxRows`, root first. */
  async findChains(
    executor: Executor,
    scopeId: string,
    {
      ids,
      maxRows,
    }: { readonly ids: readonly string[]; readonly maxRows: number },
  ): Promise<ChainRow[]> {
    const { rows } = await executor.execute<ChainRow>(sql`
      WITH RECURSIVE
        chain AS (
          SELECT
            wanted.id AS target,
            wanted.id,
            wanted.digest,
            wanted.base_id,
            wanted.encoding,
            wanted.payload,
            wanted.erased_at,
            0 AS lvl
          FROM
            stored_text AS wanted
          WHERE
            wanted.scope_id = ${scopeId}
            AND wanted.id = any (${sql.param([...ids])}::uuid[])
          UNION ALL
          SELECT
            chain.target,
            base.id,
            base.digest,
            base.base_id,
            base.encoding,
            base.payload,
            base.erased_at,
            chain.lvl + 1
          FROM
            chain
            INNER JOIN stored_text AS base ON base.scope_id = ${scopeId}
            AND base.id = chain.base_id
          WHERE
            chain.lvl < ${maxRows - 1}
        )
      SELECT
        target,
        id,
        digest,
        base_id,
        encoding,
        payload,
        erased_at
      FROM
        chain
      ORDER BY
        target,
        lvl DESC
    `);
    return rows;
  }

  async insert(tx: Tx, rows: NewStoredText[]): Promise<void> {
    await tx.insert(storedText).values(rows);
  }
}
