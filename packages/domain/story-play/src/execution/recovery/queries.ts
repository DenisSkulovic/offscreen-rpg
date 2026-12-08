import { sql, type SQL } from 'drizzle-orm';

export const RECONCILE_BATCH = 50;

/** Funded attempts still unstarted after the request's own start had its chance. */
export const pendingStartsQuery = (): SQL => sql`
  select id from story_play_attempt
  where status = 'running' and start_state = 'pending'
    and usage_operation_id is not null
    and start_requested_at < now() - interval '30 seconds'
  order by random() limit ${RECONCILE_BATCH}`;

/** Published foundations that should continue and have no opening admission yet. */
export const dueOpeningsQuery = (): SQL => sql`
  select m.id from story_play_admission m
  join story_publication p on p.admission_id = m.id and p.kind = 'foundation'
  where m.purpose = 'initialization' and m.opening_policy = 'continue'
    and m.opening_block is null
    and not exists (
      select 1 from story_play_admission o
      where o.story_id = m.story_id and o.base_sequence = p.sequence)
  order by random() limit ${RECONCILE_BATCH}`;

export const heldAttemptsQuery = (): SQL => sql`
  select a.id, a.executor_ref, m.story_id from story_play_attempt a
  join story_play_admission m on m.id = a.admission_id
  where a.status = 'held' and a.executor_ref is not null
    and a.usage_operation_id is not null
  order by random() limit ${RECONCILE_BATCH}`;

/**
 * Bound attempts still `running` or `sealed`; only those whose Run is over are acted on.
 * `expired` is past the 24 h run timeout, when a Run the server no longer knows is over.
 */
export const unclosedAttemptsQuery = (): SQL => sql`
  select a.id, a.status, a.executor_ref, m.story_id,
         a.start_requested_at < now() - interval '24 hours' as expired
  from story_play_attempt a
  join story_play_admission m on m.id = a.admission_id
  where a.status in ('running', 'sealed') and a.executor_ref is not null
    and a.usage_operation_id is not null
    and a.start_requested_at < now() - interval '30 seconds'
  order by random() limit ${RECONCILE_BATCH}`;

export const erasurePendingQuery = (): SQL => sql`
  select a.id, a.status, a.executor_ref is null as unbound, m.story_id,
         a.erasure_pending_at::text as marked
  from story_play_attempt a
  join story_play_admission m on m.id = a.admission_id
  where a.erasure_pending_at is not null
  order by random() limit ${RECONCILE_BATCH}`;
