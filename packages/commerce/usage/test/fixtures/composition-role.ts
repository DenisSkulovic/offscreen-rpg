// Disposable native role for composed Usage + Story Play transactions (W6-04 T07).
// Mirrors `game_runtime` only on story-play terminal tables (see STORY_PLAY_TERMINAL_TABLES
// in schema-registry-identity.test.ts) plus the narrow Usage custody grants composed
// finance transactions need. Never granted to `game_runtime`.
import { randomBytes } from 'node:crypto';
import type { Client } from 'pg';
import { AUTH } from './authority.js';
import {
  RUNTIME,
  USAGE_TABLES,
  urlFor,
  withClient,
  type Profile,
} from './postgres.js';

export const COMPOSITION_RUNTIME = 'usage_composition_runtime';

const ORDINARY =
  'NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS';

/** Same qualified set as STORY_PLAY_TERMINAL_TABLES without the schema prefix. */
const STORY_PLAY_TABLES = [
  'story_play_admission',
  'story_play_attempt',
  'story_play_command',
  'story_play_content',
  'story_play_tool_effect',
  'story_play_working_revision',
  'story_publication',
  'story_publication_at_hand',
  'story_publication_document',
  'story_retained_draft',
  'working_file',
  'working_receipt',
  'working_set',
] as const;

export interface CompositionRole {
  readonly url: string;
  drop(client: Client): Promise<void>;
}

/** Creates the role and grants; caller drops on cleanup. */
export async function createCompositionRole(
  profile: Profile,
): Promise<CompositionRole> {
  const password = randomBytes(12).toString('hex');
  const tableList = STORY_PLAY_TABLES as unknown as string[];
  // game_migrate is NOCREATEROLE. The owned postgres superuser creates this
  // disposable role; game_runtime never receives it.
  await withClient(
    urlFor(profile.admin, 'postgres', profile.admin.password, profile.db),
    async (c) => {
    await c.query(
      `CREATE ROLE ${COMPOSITION_RUNTIME} LOGIN ${ORDINARY} PASSWORD '${password}'`,
    );
    await c.query(
      `GRANT CONNECT ON DATABASE ${profile.db} TO ${COMPOSITION_RUNTIME}`,
    );
    await c.query(`GRANT USAGE ON SCHEMA public TO ${COMPOSITION_RUNTIME}`);

    const tableGrants = await c.query<{
      table_name: string;
      privilege_type: string;
    }>(
      `SELECT table_name, privilege_type
         FROM information_schema.role_table_grants
        WHERE grantee = $1 AND table_schema = 'public'
          AND table_name = ANY($2::text[])`,
      [RUNTIME, tableList],
    );
    for (const { table_name, privilege_type } of tableGrants.rows) {
      await c.query(
        `GRANT ${privilege_type} ON TABLE public."${table_name}" TO ${COMPOSITION_RUNTIME}`,
      );
    }

    const colGrants = await c.query<{
      table_name: string;
      column_name: string;
      privilege_type: string;
    }>(
      `SELECT table_name, column_name, privilege_type
         FROM information_schema.column_privileges
        WHERE grantee = $1 AND table_schema = 'public'
          AND table_name = ANY($2::text[])`,
      [RUNTIME, tableList],
    );
    for (const row of colGrants.rows) {
      await c.query(
        `GRANT ${row.privilege_type} ("${row.column_name}") ON TABLE public."${row.table_name}" TO ${COMPOSITION_RUNTIME}`,
      );
    }

    const seqGrants = await c.query<{
      object_name: string;
      privilege_type: string;
    }>(
      `SELECT p.object_name, p.privilege_type
         FROM information_schema.usage_privileges p
        WHERE p.grantee = $1 AND p.object_schema = 'public' AND p.object_type = 'SEQUENCE'
          AND EXISTS (
            SELECT 1 FROM pg_class seq
            JOIN pg_depend d ON d.objid = seq.oid AND d.deptype = 'a'
            JOIN pg_class tbl ON tbl.oid = d.refobjid
            WHERE seq.relkind = 's' AND seq.relnamespace = 'public'::regnamespace
              AND tbl.relname = ANY($2::text[])
              AND seq.relname = p.object_name
          )`,
      [RUNTIME, tableList],
    );
    for (const { object_name, privilege_type } of seqGrants.rows) {
      await c.query(
        `GRANT ${privilege_type} ON SEQUENCE public."${object_name}" TO ${COMPOSITION_RUNTIME}`,
      );
    }

    const ro = COMPOSITION_RUNTIME;
    // PostgreSQL requires UPDATE on at least one column for any row-lock clause, so
    // `lockActorAndPayer`'s FOR SHARE on the payer needs one. The inert `created_at`
    // keeps every mutable payer fact out of this role's reach.
    await c.query(`GRANT UPDATE (created_at) ON usage_account TO ${ro}`);
    // The synthetic authority roots the composed transactions lock (same grants as FX_RUNTIME).
    await c.query(`GRANT USAGE ON SCHEMA ${AUTH} TO ${ro}`);
    await c.query(`GRANT SELECT ON ALL TABLES IN SCHEMA ${AUTH} TO ${ro}`);
    await c.query(
      `GRANT UPDATE (lock_marker) ON ${AUTH}.actor_root, ${AUTH}.payer_root, ${AUTH}.resource_root, ${AUTH}.ent_root TO ${ro}`,
    );
    await c.query(`GRANT SELECT ON ${USAGE_TABLES.join(', ')} TO ${ro}`);
    await c.query(
      `GRANT INSERT ON usage_operation, usage_attempt, usage_observation TO ${ro}`,
    );
    await c.query(
      `GRANT UPDATE (closed_to_new_at, close_reason, close_digest, run_binding_version, run_namespace, run_workflow_id, run_id, run_bound_at) ON usage_operation TO ${ro}`,
    );
    const attemptCols =
      'state, effect_issuer, billing_namespace, provider_effect_id, actual_usd, final_observation_id, release_observation_id, finalized_at, permit_expires_at, dispatch_committed_at';
    await c.query(`GRANT UPDATE (${attemptCols}) ON usage_attempt TO ${ro}`);
  });

  return {
    url: urlFor(
      profile.admin,
      COMPOSITION_RUNTIME,
      password,
      profile.db,
    ),
    async drop(client) {
      await client.query(`DROP ROLE IF EXISTS ${COMPOSITION_RUNTIME}`);
    },
  };
}