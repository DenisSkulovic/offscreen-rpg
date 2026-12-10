#!/usr/bin/env python3
"""USG-D01 E2 maintenance discriminator 09: protected atomic rule reconstruction.

One owned, network-less, disposable PostgreSQL container. Synthetic facts in the
accounting columns of the actual Usage relations plus the two proposed projection
relations. Not the Usage package, its migrations, roles or a qualification suite.

Question: can one protected finance transaction (5 s transaction_timeout, 1 s lock
wait) reconstruct the held total and settled buckets of every affected rule from
1M historical operations, verify them against a distinct raw-fact oracle, replace
the derived rows and publish, and does an induced timeout lose any liability?
"""
import argparse
import hashlib
import json
import pathlib
import re
import secrets
import subprocess
import threading
import time

FINANCE_LOCK = 714092631
LIVE = '00000000-0000-4000-8000-000000000001'
SCRIPTED = '00000000-0000-4000-8000-000000000002'
NOW = '2026-12-09 12:00:00+00'
HERE = pathlib.Path(__file__).resolve().parent

SCHEMA = r'''
CREATE TABLE usage_lane(id uuid PRIMARY KEY, transport text NOT NULL);
CREATE TABLE usage_account(id uuid PRIMARY KEY);
CREATE TABLE usage_operation(
  id uuid PRIMARY KEY, account_id uuid NOT NULL REFERENCES usage_account, lane_id uuid NOT NULL REFERENCES usage_lane,
  story_id text, purpose text NOT NULL, capability text NOT NULL, route_id text NOT NULL,
  provider_id text NOT NULL, model_id text NOT NULL, cap_microusd bigint NOT NULL CHECK (cap_microusd > 0),
  created_at timestamptz NOT NULL, closed_to_new_at timestamptz);
CREATE INDEX usage_operation_open_scope_idx ON usage_operation(account_id, story_id, lane_id, closed_to_new_at);
CREATE TABLE usage_attempt(
  id uuid PRIMARY KEY, operation_id uuid NOT NULL REFERENCES usage_operation, lane_id uuid NOT NULL,
  ordinal int NOT NULL, state text NOT NULL, reserved_microusd bigint NOT NULL CHECK (reserved_microusd > 0),
  dispatch_committed_at timestamptz, actual_usd numeric, finalized_at timestamptz,
  UNIQUE (operation_id, ordinal));
CREATE TABLE usage_observation(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  attempt_id uuid NOT NULL REFERENCES usage_attempt, digest text NOT NULL, UNIQUE (attempt_id, digest));
CREATE TABLE usage_policy_revision(lane_id uuid NOT NULL REFERENCES usage_lane, scope_kind text NOT NULL,
  scope_key text NOT NULL, revision bigint NOT NULL, rules jsonb NOT NULL, created_at timestamptz NOT NULL,
  PRIMARY KEY (lane_id, scope_kind, scope_key, revision));
CREATE TABLE usage_admin_action(id uuid PRIMARY KEY, kind text NOT NULL, lane_id uuid NOT NULL,
  scope_kind text, scope_key text, expected_revision bigint, result_revision bigint,
  resolution_evidence jsonb NOT NULL, created_at timestamptz NOT NULL);
-- The two proposed projection relations.
CREATE TABLE usage_rule_total(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lane_id uuid NOT NULL REFERENCES usage_lane, scope_kind text NOT NULL, scope_key text NOT NULL,
  rule_key text NOT NULL, semantics_digest text NOT NULL,
  held_microusd numeric NOT NULL CHECK (held_microusd >= 0 AND scale(held_microusd) = 0),
  status text NOT NULL CHECK (status IN ('valid', 'faulted')),
  UNIQUE (lane_id, scope_kind, scope_key, rule_key));
CREATE TABLE usage_rule_bucket(rule_id bigint NOT NULL REFERENCES usage_rule_total, bucket_start timestamptz NOT NULL,
  debit_microusd numeric NOT NULL CHECK (debit_microusd >= 0 AND scale(debit_microusd) = 0),
  PRIMARY KEY (rule_id, bucket_start));

INSERT INTO usage_lane VALUES ('00000000-0000-4000-8000-000000000001', 'live'),
  ('00000000-0000-4000-8000-000000000002', 'scripted');
INSERT INTO usage_account SELECT md5('account' || i)::uuid FROM generate_series(1, 10000) i;
-- Account 1 owns every tenth operation (the heavy account); 5% of operations use the scripted lane.
INSERT INTO usage_operation
SELECT md5('op' || i)::uuid,
  md5('account' || CASE WHEN i % 10 = 0 THEN 1 ELSE 2 + i % 9999 END)::uuid,
  CASE WHEN i % 20 = 7 THEN '00000000-0000-4000-8000-000000000002'::uuid ELSE '00000000-0000-4000-8000-000000000001'::uuid END,
  NULL, CASE WHEN (i / 3) % 2 = 0 THEN 'story' ELSE 'support' END,
  CASE WHEN i % 2 = 0 THEN 'text' ELSE 'image' END, 'route-' || i % 3, 'p-' || (i / 7) % 2, 'm-' || i % 5,
  300000, c, CASE WHEN i > :n - 100 THEN NULL ELSE c + interval '60 seconds' END
FROM generate_series(1, :n) i,
  LATERAL (SELECT timestamptz '2026-12-09 12:00:00+00' - ((i::bigint * 2593) % 2592000) * interval '1 second'
    - (i % 997) * interval '1 microsecond' AS c) t;
-- First attempt: the last 100 operations stay open with reserved/committed/uncertain sends;
-- closed history is settled, released or (rarely) still uncertain.
INSERT INTO usage_attempt
SELECT md5('a1-' || i)::uuid, o.id, o.lane_id, 1, s.state, 40000,
  CASE WHEN s.state IN ('reserved', 'released') THEN NULL ELSE o.created_at + interval '5 seconds' END,
  CASE WHEN s.state = 'settled' THEN 0.00012345 + (i % 97) * 0.0000731 END,
  CASE WHEN s.state IN ('settled', 'released') THEN o.created_at + interval '30 seconds' END
FROM generate_series(1, :n) i JOIN usage_operation o ON o.id = md5('op' || i)::uuid,
  LATERAL (SELECT CASE WHEN i > :n - 100 THEN (ARRAY['reserved', 'dispatch_committed', 'uncertain'])[1 + i % 3]
    WHEN i % 1009 = 0 THEN 'uncertain' WHEN i % 31 = 0 THEN 'released' ELSE 'settled' END AS state) s;
-- Every seventh closed operation has a second settled send, every 47th of those an overrun.
INSERT INTO usage_attempt
SELECT md5('a2-' || i)::uuid, o.id, o.lane_id, 2, 'settled', 40000, o.created_at + interval '20 seconds',
  CASE WHEN i % 47 = 0 THEN 0.40000001 ELSE 0.0021 END, o.created_at + interval '40 seconds'
FROM generate_series(1, :n) i JOIN usage_operation o ON o.id = md5('op' || i)::uuid
WHERE i % 7 = 0 AND i <= :n - 100;
CREATE INDEX usage_attempt_operation_idx ON usage_attempt(operation_id);
CREATE INDEX usage_attempt_settled_idx ON usage_attempt(dispatch_committed_at, operation_id) WHERE state = 'settled';
CREATE INDEX usage_attempt_unresolved_idx ON usage_attempt(state, dispatch_committed_at)
  WHERE state IN ('dispatch_committed', 'uncertain');

-- Builder bucket arithmetic over a fact piece: its UTC hour and exact start epoch.
-- Vilnius midnights and hour-aligned anchors fall on UTC hours; other anchors are
-- exact sub-hour cut points, so every fact of a piece shares each rule's bucket.
CREATE FUNCTION bucket_of(kind text, anchor timestamptz, dur bigint, hr bigint, ps numeric) RETURNS timestamptz
LANGUAGE sql STABLE AS $$
  SELECT CASE kind
    WHEN 'lifetime' THEN '-infinity'::timestamptz
    WHEN 'local_day' THEN date_trunc('day', to_timestamp(hr * 3600) AT TIME ZONE 'Europe/Vilnius') AT TIME ZONE 'Europe/Vilnius'
    WHEN 'anchored_duration' THEN anchor + (floor((ps - extract(epoch FROM anchor)) / dur))::bigint * dur * interval '1 second'
    ELSE to_timestamp(hr * 3600) END $$;
CREATE FUNCTION assert_zero(n numeric, label text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN IF n IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'comparison refused: % mismatches=%', label, n; END IF; RETURN label || ' ok'; END $$;
CREATE FUNCTION op_held(p_op uuid) RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN o.closed_to_new_at IS NULL THEN greatest(0, o.cap_microusd - x.a - x.p) ELSE 0 END + x.p
  FROM usage_operation o, LATERAL (SELECT
    coalesce(sum(ceil(actual_usd * 1000000)) FILTER (WHERE state = 'settled'), 0) a,
    coalesce(sum(reserved_microusd) FILTER (WHERE state IN ('reserved', 'dispatch_committed', 'uncertain')), 0) p
    FROM usage_attempt WHERE operation_id = p_op) x WHERE o.id = p_op $$;
CREATE VIEW latest_policy AS SELECT DISTINCT ON (lane_id, scope_kind, scope_key) *
  FROM usage_policy_revision ORDER BY lane_id, scope_kind, scope_key, revision DESC;
CREATE FUNCTION rule_matches(r jsonb, capability text, route_id text, provider_id text, model_id text, purpose text)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT (r->>'capability' IS NULL OR r->>'capability' = capability) AND (r->>'route_id' IS NULL OR r->>'route_id' = route_id)
    AND (r->>'provider_id' IS NULL OR r->>'provider_id' = provider_id) AND (r->>'model_id' IS NULL OR r->>'model_id' = model_id)
    AND (r->>'purpose' IS NULL OR r->>'purpose' = purpose) $$;
-- Ordinary settlement with exact projection maintenance: one conditional transition,
-- its before/after H delta and the settled debit, applied only to valid matching rules.
CREATE FUNCTION settle_attempt(p_attempt uuid, p_actual numeric, p_digest text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v_op uuid; v_t timestamptz; v_before numeric; v_after numeric; r record;
BEGIN
  PERFORM set_config('lock_timeout', '1s', true);
  PERFORM pg_advisory_xact_lock(714092631);
  IF EXISTS (SELECT 1 FROM usage_observation WHERE attempt_id = p_attempt AND digest = p_digest) THEN RETURN 'replay'; END IF;
  SELECT operation_id, dispatch_committed_at INTO v_op, v_t FROM usage_attempt WHERE id = p_attempt;
  v_before := op_held(v_op);
  UPDATE usage_attempt SET state = 'settled', actual_usd = p_actual, finalized_at = clock_timestamp()
    WHERE id = p_attempt AND state IN ('dispatch_committed', 'uncertain');
  IF NOT FOUND THEN RAISE EXCEPTION 'attempt not settleable'; END IF;
  INSERT INTO usage_observation(attempt_id, digest) VALUES (p_attempt, p_digest);
  v_after := op_held(v_op);
  FOR r IN SELECT t.id, j.value AS rule FROM usage_operation o
      JOIN usage_lane ol ON ol.id = o.lane_id JOIN usage_lane pl ON pl.transport = ol.transport
      JOIN latest_policy lp ON lp.lane_id = pl.id
        AND (lp.scope_kind = 'platform' OR (lp.scope_kind = 'account' AND lp.scope_key = o.account_id::text))
      CROSS JOIN LATERAL jsonb_array_elements(lp.rules) j
      JOIN usage_rule_total t ON t.lane_id = pl.id AND t.scope_kind = lp.scope_kind AND t.scope_key = lp.scope_key
        AND t.rule_key = j.value->>'k'
      WHERE o.id = v_op AND t.status = 'valid'
        AND rule_matches(j.value, o.capability, o.route_id, o.provider_id, o.model_id, o.purpose)
  LOOP
    UPDATE usage_rule_total SET held_microusd = held_microusd + (v_after - v_before) WHERE id = r.id;
    INSERT INTO usage_rule_bucket VALUES (r.id, bucket_of(r.rule->>'wkind', (r.rule->>'anchor')::timestamptz,
        (r.rule->>'dur_s')::bigint, floor(extract(epoch FROM v_t) / 3600)::bigint, extract(epoch FROM v_t)), ceil(p_actual * 1000000))
      ON CONFLICT (rule_id, bucket_start) DO UPDATE SET debit_microusd = usage_rule_bucket.debit_microusd + excluded.debit_microusd;
  END LOOP;
  RETURN 'settled';
END $$;
VACUUM ANALYZE;
'''

RULE_COLUMNS = ('k text, capability text, route_id text, provider_id text, model_id text, purpose text, '
                'wkind text, anchor timestamptz, dur_s bigint, digest text')

# Matching facts: lanes sharing the policy lane's transport (current projectRule pooling).
FACT_SCOPE = """l.transport = (SELECT transport FROM usage_lane WHERE id = :'lane'::uuid)
  AND (:'scope_kind' = 'platform' OR o.account_id = nullif(:'scope_key', 'platform')::uuid)"""
DIM_MATCH = """(r.capability IS NULL OR r.capability = {f}.capability) AND (r.route_id IS NULL OR r.route_id = {f}.route_id)
  AND (r.provider_id IS NULL OR r.provider_id = {f}.provider_id) AND (r.model_id IS NULL OR r.model_id = {f}.model_id)
  AND (r.purpose IS NULL OR r.purpose = {f}.purpose)"""
DIMS = 'capability, route_id, provider_id, model_id, purpose'


ORACLE = f"""ANALYZE rules;
CREATE TEMP TABLE o_bucket ON COMMIT DROP AS
WITH specs AS (SELECT DISTINCT wkind, CASE WHEN wkind = 'anchored_duration' THEN anchor END anchor,
    CASE WHEN wkind = 'anchored_duration' THEN dur_s END dur_s FROM rules),
raw AS (SELECT o.{DIMS.replace(", ", ", o.")}, a.dispatch_committed_at t, a.actual_usd
  FROM usage_operation o JOIN usage_lane l ON l.id = o.lane_id JOIN usage_attempt a ON a.operation_id = o.id
  WHERE a.state = 'settled' AND {FACT_SCOPE}),
sums AS (SELECT s.wkind, s.anchor, s.dur_s, {DIMS}, CASE s.wkind WHEN 'lifetime' THEN '-infinity'::timestamptz
    WHEN 'local_day' THEN ((f.t AT TIME ZONE 'Europe/Vilnius')::date)::timestamp AT TIME ZONE 'Europe/Vilnius'
    WHEN 'anchored_duration' THEN date_bin(make_interval(secs => s.dur_s), f.t, s.anchor)
    ELSE date_bin('1 hour', f.t, timestamptz '2000-01-01 00:00:00+00') END b,
  sum(ceil(f.actual_usd * 1000000)) debit
  FROM raw f CROSS JOIN specs s GROUP BY s.wkind, s.anchor, s.dur_s, {DIMS}, b)
SELECT r.k, x.b, sum(x.debit) debit FROM rules r JOIN sums x ON x.wkind = r.wkind
  AND x.anchor IS NOT DISTINCT FROM (CASE WHEN r.wkind = 'anchored_duration' THEN r.anchor END)
  AND x.dur_s IS NOT DISTINCT FROM (CASE WHEN r.wkind = 'anchored_duration' THEN r.dur_s END)
  AND {DIM_MATCH.format(f='x')} GROUP BY r.k, x.b;
CREATE TEMP TABLE o_held ON COMMIT DROP AS
WITH pending AS (SELECT o.{DIMS.replace(", ", ", o.")}, a.reserved_microusd amount
  FROM usage_attempt a JOIN usage_operation o ON o.id = a.operation_id JOIN usage_lane l ON l.id = o.lane_id
  WHERE a.state IN ('reserved', 'dispatch_committed', 'uncertain') AND {FACT_SCOPE}),
unreserved AS (SELECT o.{DIMS.replace(", ", ", o.")}, greatest(0, o.cap_microusd
    - (SELECT coalesce(sum(ceil(x.actual_usd * 1000000)), 0) FROM usage_attempt x WHERE x.operation_id = o.id AND x.state = 'settled')
    - (SELECT coalesce(sum(x.reserved_microusd), 0) FROM usage_attempt x WHERE x.operation_id = o.id
        AND x.state IN ('reserved', 'dispatch_committed', 'uncertain'))) amount
  FROM usage_operation o JOIN usage_lane l ON l.id = o.lane_id WHERE o.closed_to_new_at IS NULL AND {FACT_SCOPE}),
by_dims AS (SELECT {DIMS}, sum(amount) h FROM (SELECT * FROM pending UNION ALL SELECT * FROM unreserved) u GROUP BY {DIMS})
SELECT r.k, coalesce(sum(d.h), 0) held FROM rules r LEFT JOIN by_dims d ON {DIM_MATCH.format(f='d')} GROUP BY r.k;
"""


def protected_script(mode, corrupt='', sleep=0):
    """One protected transaction: identity, reconstruction, independent oracle, replace, publish."""
    rules = f"CREATE TEMP TABLE rules ON COMMIT DROP AS SELECT * FROM jsonb_to_recordset(:'rules'::jsonb) AS r({RULE_COLUMNS});"
    publish = ("""INSERT INTO usage_policy_revision SELECT :'lane'::uuid, :'scope_kind', :'scope_key', :expected + 1,
  coalesce((SELECT rules FROM latest_policy WHERE lane_id = :'lane'::uuid AND scope_kind = :'scope_kind' AND scope_key = :'scope_key'), '[]'::jsonb) || :'rules'::jsonb,
  clock_timestamp();
INSERT INTO usage_admin_action VALUES (:'cmd'::uuid, 'publish_policy', :'lane'::uuid, :'scope_kind', :'scope_key', :expected, :expected + 1,
  jsonb_build_object('reconstructed', (SELECT count(*) FROM rules)), clock_timestamp());"""
               if mode == 'publish' else
               """INSERT INTO usage_admin_action VALUES (:'cmd'::uuid, 'repair_projection', :'lane'::uuid, :'scope_kind', :'scope_key', :expected, :expected,
  jsonb_build_object('reconstructed', (SELECT count(*) FROM rules)), clock_timestamp());""")
    existing = "true" if mode == 'publish' else "t.status <> 'faulted'"
    existing_label = "no existing binding" if mode == 'publish' else "every target faulted"
    odims = ", ".join("o." + d for d in DIMS.split(", "))
    return f"""\\timing on
\\echo step begin
BEGIN;
SET LOCAL transaction_timeout = '5s';
SET LOCAL lock_timeout = '1s';
SET LOCAL work_mem = '64MB';
\\echo step lock
SELECT pg_advisory_xact_lock({FINANCE_LOCK});
\\echo step identity
SELECT assert_zero((SELECT count(*) FROM usage_admin_action WHERE id = :'cmd'::uuid), 'command id free');
SELECT assert_zero(coalesce((SELECT max(revision) FROM usage_policy_revision WHERE lane_id = :'lane'::uuid
  AND scope_kind = :'scope_kind' AND scope_key = :'scope_key'), 0) - :expected, 'expected revision');
{rules}
SELECT assert_zero((SELECT count(*) FROM rules r JOIN usage_rule_total t ON t.lane_id = :'lane'::uuid AND t.scope_kind = :'scope_kind'
  AND t.scope_key = :'scope_key' AND t.rule_key = r.k WHERE {existing}), '{existing_label}');
\\echo step reconstruct
ANALYZE rules;
CREATE TEMP TABLE cuts ON COMMIT DROP AS SELECT array_agg(c ORDER BY c) cuts FROM (
  SELECT 0::numeric c UNION
  SELECT mod(mod(extract(epoch FROM w.anchor), w.g) + w.g + k * w.g, 3600)
  FROM (SELECT DISTINCT anchor, gcd(dur_s, 3600) g FROM rules WHERE wkind = 'anchored_duration') w,
    LATERAL generate_series(0, 3600 / w.g - 1) k) s;
CREATE TEMP TABLE pieces ON COMMIT DROP AS
SELECT {odims}, floor(x.e / 3600)::bigint hr, width_bucket(mod(x.e, 3600), c.cuts) seg, sum(ceil(a.actual_usd * 1000000)) amt
FROM usage_attempt a JOIN usage_operation o ON o.id = a.operation_id JOIN usage_lane l ON l.id = o.lane_id
  CROSS JOIN cuts c CROSS JOIN LATERAL (SELECT extract(epoch FROM a.dispatch_committed_at) e) x
WHERE a.state = 'settled' AND {FACT_SCOPE}
GROUP BY {odims}, hr, seg;
ANALYZE pieces;
CREATE TEMP TABLE c_bucket ON COMMIT DROP AS
WITH hourly AS (SELECT {DIMS}, hr, sum(amt) amt FROM pieces GROUP BY {DIMS}, hr),
spec AS (SELECT DISTINCT wkind, anchor, dur_s, wkind = 'anchored_duration'
    AND (mod(extract(epoch FROM anchor), 3600) <> 0 OR dur_s % 3600 <> 0) AS split FROM rules),
hour_map AS (SELECT s.wkind, s.anchor, s.dur_s, h.hr, bucket_of(s.wkind, s.anchor, s.dur_s, h.hr, h.hr * 3600) b
  FROM spec s CROSS JOIN (SELECT DISTINCT hr FROM pieces) h WHERE NOT s.split),
piece_map AS (SELECT s.wkind, s.anchor, s.dur_s, p.hr, p.seg, bucket_of(s.wkind, s.anchor, s.dur_s, p.hr, p.hr * 3600 + c.cuts[p.seg]) b
  FROM spec s CROSS JOIN (SELECT DISTINCT hr, seg FROM pieces) p CROSS JOIN cuts c WHERE s.split)
SELECT r.k, m.b, sum(h.amt) debit FROM rules r
  JOIN hour_map m ON m.wkind = r.wkind AND m.anchor IS NOT DISTINCT FROM r.anchor AND m.dur_s IS NOT DISTINCT FROM r.dur_s
  JOIN hourly h ON h.hr = m.hr AND {DIM_MATCH.format(f='h')}
GROUP BY r.k, m.b HAVING sum(h.amt) <> 0
UNION ALL
SELECT r.k, m.b, sum(p.amt) FROM rules r
  JOIN piece_map m ON m.wkind = r.wkind AND m.anchor = r.anchor AND m.dur_s = r.dur_s
  JOIN pieces p ON p.hr = m.hr AND p.seg = m.seg AND {DIM_MATCH.format(f='p')}
GROUP BY r.k, m.b HAVING sum(p.amt) <> 0;
CREATE TEMP TABLE c_held ON COMMIT DROP AS
WITH active AS (SELECT id FROM usage_operation WHERE closed_to_new_at IS NULL
  UNION SELECT operation_id FROM usage_attempt WHERE state IN ('dispatch_committed', 'uncertain')),
h AS (SELECT {odims}, op_held(o.id) h FROM active ac
  JOIN usage_operation o ON o.id = ac.id JOIN usage_lane l ON l.id = o.lane_id WHERE {FACT_SCOPE})
SELECT r.k, coalesce(sum(h.h), 0) held FROM rules r LEFT JOIN h ON {DIM_MATCH.format(f='h')} GROUP BY r.k;
{corrupt}
\\echo step oracle
{ORACLE}
\\echo step compare
SELECT assert_zero((SELECT count(*) FROM c_held c FULL JOIN o_held o USING (k) WHERE c.held IS DISTINCT FROM o.held), 'held');
SELECT assert_zero((SELECT count(*) FROM c_bucket c FULL JOIN o_bucket o USING (k, b)
  WHERE coalesce(c.debit, 0) <> coalesce(o.debit, 0)), 'buckets');
SELECT assert_zero((SELECT count(*) FROM rules r WHERE NOT EXISTS (SELECT 1 FROM c_held c WHERE c.k = r.k)), 'rule coverage');
SELECT 'compared', (SELECT count(*) FROM o_held), (SELECT count(*) FROM o_bucket);
\\echo step replace
DELETE FROM usage_rule_bucket WHERE rule_id IN (SELECT t.id FROM usage_rule_total t JOIN rules r ON t.rule_key = r.k
  WHERE t.lane_id = :'lane'::uuid AND t.scope_kind = :'scope_kind' AND t.scope_key = :'scope_key');
INSERT INTO usage_rule_total(lane_id, scope_kind, scope_key, rule_key, semantics_digest, held_microusd, status)
SELECT :'lane'::uuid, :'scope_kind', :'scope_key', r.k, r.digest, c.held, 'valid' FROM rules r JOIN c_held c USING (k)
ON CONFLICT (lane_id, scope_kind, scope_key, rule_key) DO UPDATE SET held_microusd = excluded.held_microusd, status = 'valid'
  WHERE usage_rule_total.semantics_digest = excluded.semantics_digest;
SELECT assert_zero((SELECT count(*) FROM rules r LEFT JOIN usage_rule_total t ON t.lane_id = :'lane'::uuid AND t.scope_kind = :'scope_kind'
  AND t.scope_key = :'scope_key' AND t.rule_key = r.k AND t.semantics_digest = r.digest AND t.status = 'valid' WHERE t.id IS NULL), 'replaced');
INSERT INTO usage_rule_bucket SELECT t.id, c.b, c.debit FROM c_bucket c JOIN usage_rule_total t ON t.rule_key = c.k
  AND t.lane_id = :'lane'::uuid AND t.scope_kind = :'scope_kind' AND t.scope_key = :'scope_key';
\\echo step publish
{publish}
{"SELECT pg_sleep(%d);" % sleep if sleep else ""}
\\echo step commit
COMMIT;
"""


AUDIT = f"""-- Full oracle over every stored valid rule of one scope (not timed, not part of the protected path).
BEGIN;
CREATE TEMP TABLE rules ON COMMIT DROP AS SELECT r.*, t.held_microusd stored_held, t.id rule_id
  FROM latest_policy lp CROSS JOIN LATERAL jsonb_to_recordset(lp.rules) AS r({RULE_COLUMNS})
  JOIN usage_rule_total t ON t.lane_id = lp.lane_id AND t.scope_kind = lp.scope_kind AND t.scope_key = lp.scope_key AND t.rule_key = r.k
  WHERE lp.lane_id = :'lane'::uuid AND lp.scope_kind = :'scope_kind' AND lp.scope_key = :'scope_key' AND t.status = 'valid';
{ORACLE}
SELECT (SELECT count(*) FROM rules),
  (SELECT count(*) FROM rules r JOIN o_held o USING (k) WHERE r.stored_held <> o.held),
  (SELECT count(*) FROM (SELECT r.k, b.bucket_start b, b.debit_microusd debit FROM rules r JOIN usage_rule_bucket b ON b.rule_id = r.rule_id) s
     FULL JOIN o_bucket o USING (k, b) WHERE coalesce(s.debit, 0) <> coalesce(o.debit, 0));
COMMIT;
"""


def rule(k, window, anchor=None, dur=None, **selector):
    sel = {f: selector.get(f) for f in ('capability', 'route_id', 'provider_id', 'model_id', 'purpose')}
    digest = hashlib.sha256(json.dumps({'selector': sel, 'window': [window, anchor, dur]}, sort_keys=True).encode()).hexdigest()
    return {'k': k, **sel, 'wkind': window, 'anchor': anchor, 'dur_s': dur, 'digest': digest}


PLATFORM_MANDATORY = [rule('platform-lifetime', 'lifetime'), rule('platform-day', 'local_day')]
ADDITIVE = [
    rule('text-lifetime', 'lifetime', capability='text'),
    rule('p1-lifetime', 'lifetime', provider_id='p-1'),
    rule('support-m3-lifetime', 'lifetime', purpose='support', model_id='m-3'),
    rule('image-day', 'local_day', capability='image'),
    rule('route1-day', 'local_day', route_id='route-1'),
    rule('six-hours', 'anchored_duration', '2026-10-01 03:17:00+00', 21600),
    rule('week', 'anchored_duration', '2026-10-02 05:43:21.123456+00', 604800),
    rule('m2-ninety-minutes', 'anchored_duration', '2026-10-03 00:07:30+00', 5400, model_id='m-2'),
    rule('rolling-hour', 'rolling', dur=3600),
    rule('rolling-day', 'rolling', dur=86400),
    rule('rolling-week', 'rolling', dur=604800),
    rule('p0-rolling-30d', 'rolling', dur=2592000, provider_id='p-0'),
    rule('text-route2-3h', 'rolling', dur=10800, capability='text', route_id='route-2'),
    rule('m0-lifetime', 'lifetime', model_id='m-0'),
    rule('story-day', 'local_day', purpose='story'),
    rule('vilnius-day-anchored', 'anchored_duration', '2026-01-01 00:00:00+02', 86400),
    rule('support-rolling-2h', 'rolling', dur=7200, purpose='support'),
    rule('narrow-lifetime', 'lifetime', capability='image', route_id='route-0', provider_id='p-1', model_id='m-4', purpose='story'),
]
assert len(ADDITIVE) == 18 and len({r['k'] for r in PLATFORM_MANDATORY + ADDITIVE}) == 20
ACCOUNT_BASE = [rule('sponsored-lifetime', 'lifetime')]
ACCOUNT_ADDITIVE = ADDITIVE + [rule('account-day', 'local_day')]
HEAVY = None  # filled from the database


def run(cmd, data=None, timeout=120, check=True):
    result = subprocess.run(cmd, input=data, text=True, capture_output=True, timeout=timeout)
    if check and result.returncode != 0:
        raise RuntimeError(f'{cmd[:3]} exited {result.returncode}: {result.stderr.strip()[-1500:]}')
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--image', default='postgres:18.7-trixie')
    parser.add_argument('--operations', type=int, default=1_000_000)
    parser.add_argument('--receipt', type=pathlib.Path)
    args = parser.parse_args()
    receipt = {'question': __doc__.strip().split('\n\n')[1], 'operations': args.operations, 'cases': [], 'checks': []}
    image = run(['docker', 'image', 'inspect', '--format', '{{.Id}}', args.image]).stdout.strip()
    receipt['image'] = {'ref': args.image, 'id': image}
    receipt['specimen_sha256'] = hashlib.sha256(pathlib.Path(__file__).read_bytes()).hexdigest()
    suffix = secrets.token_hex(4)
    cid = run(['docker', 'run', '--pull=never', '--detach', '--rm', '--name', 'usg-e2-maint-' + suffix,
               '--label', 'offscreen.specimen=usg-e2-maint-' + suffix, '--network', 'none', '--cpus', '2',
               '--memory', '2g', '--pids-limit', '128', '--shm-size', '256m',
               '-e', 'POSTGRES_PASSWORD=' + secrets.token_urlsafe(24), image], timeout=60).stdout.strip()
    print('owned container', cid, flush=True)

    def psql(script, variables=(), timeout=600, check=True):
        cmd = ['docker', 'exec', '-i', cid, 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'spec']
        for name, value in variables:
            cmd += ['-v', f'{name}={value}']
        return run(cmd, data=script, timeout=timeout, check=check)

    def checked(label, ok, detail=None):
        receipt['checks'].append({'label': label, 'pass': bool(ok), 'detail': detail})
        print(('PASS ' if ok else 'FAIL ') + label, detail if detail is not None else '', flush=True)

    def state():
        return psql("""SELECT json_build_object(
          'revisions', (SELECT json_object_agg(scope_kind || ':' || scope_key, revision) FROM latest_policy),
          'actions', (SELECT count(*) FROM usage_admin_action),
          'rules', (SELECT count(*) FROM usage_rule_total), 'faulted', (SELECT count(*) FROM usage_rule_total WHERE status = 'faulted'),
          'buckets', (SELECT count(*) FROM usage_rule_bucket), 'bucket_sum', (SELECT coalesce(sum(debit_microusd), 0) FROM usage_rule_bucket),
          'held_sum', (SELECT coalesce(sum(held_microusd), 0) FROM usage_rule_total),
          'settled', (SELECT count(*) FROM usage_attempt WHERE state = 'settled'),
          'possibly_sent', (SELECT count(*) FROM usage_attempt WHERE state IN ('dispatch_committed', 'uncertain')),
          'pending_microusd', (SELECT coalesce(sum(reserved_microusd), 0) FROM usage_attempt WHERE state IN ('reserved', 'dispatch_committed', 'uncertain')))""").stdout.strip()

    def protected(name, mode, lane, scope_kind, scope_key, rules, expected, corrupt='', sleep=0, expect_ok=True):
        variables = [('lane', lane), ('scope_kind', scope_kind), ('scope_key', scope_key), ('expected', str(expected)),
                     ('cmd', str(__import__('uuid').uuid4())), ('rules', json.dumps(rules))]
        before = state()
        started = time.monotonic()
        result = psql(protected_script(mode, corrupt, sleep), variables, check=False)
        wall = time.monotonic() - started
        steps, step, total, lock_held = {}, None, 0.0, 0.0
        for line in result.stdout.splitlines():
            if line.startswith('step '):
                step = line[5:]
                continue
            m = re.match(r'Time: ([0-9.]+) ms', line)
            if m:
                ms = float(m.group(1))
                steps[step] = round(steps.get(step, 0.0) + ms, 3)
                total += ms
                if step not in ('begin',):
                    lock_held += ms
        case = {'name': name, 'mode': mode, 'scope': scope_kind, 'rules': len(rules), 'exit': result.returncode,
                'statement_ms_total': round(total, 3), 'lock_held_ms': round(lock_held, 3), 'steps_ms': steps,
                'client_wall_s': round(wall, 3), 'stderr': result.stderr.strip()[-600:],
                'outputs': [l for l in result.stdout.splitlines() if not l.startswith(('Time:', 'step '))][-8:]}
        after = state()
        case['state_unchanged'] = before == after
        receipt['cases'].append(case)
        print(json.dumps(case), flush=True)
        if expect_ok:
            checked(f'{name}: committed within 5 s', result.returncode == 0 and 'commit' in steps, case['statement_ms_total'])
        else:
            checked(f'{name}: refused and wrote nothing', result.returncode != 0 and before == after, case['stderr'][-200:])
        return case

    def audit(label, lane, scope_kind, scope_key):
        out = psql(AUDIT, [('lane', lane), ('scope_kind', scope_kind), ('scope_key', scope_key)]).stdout.strip().splitlines()[-1]
        rules_n, held_bad, bucket_bad = (int(x) for x in out.split('|'))
        checked(f'audit {label}: stored projections equal raw facts', rules_n > 0 and held_bad == 0 and bucket_bad == 0,
                {'rules': rules_n, 'held_mismatch': held_bad, 'bucket_mismatch': bucket_bad})

    try:
        for _ in range(60):
            if run(['docker', 'exec', cid, 'pg_isready', '-U', 'postgres'], timeout=5, check=False).returncode == 0:
                break
            time.sleep(1)
        time.sleep(2)
        run(['docker', 'exec', cid, 'psql', '-X', '-qAt', '-U', 'postgres', '-c', 'CREATE DATABASE spec'], timeout=30)
        receipt['version'] = psql('SELECT version();').stdout.strip()
        receipt['limits'] = json.loads(run(['docker', 'inspect', '--format',
            '{"network":"{{.HostConfig.NetworkMode}}","nano_cpus":{{.HostConfig.NanoCpus}},"memory":{{.HostConfig.Memory}},"ports":{{json .HostConfig.PortBindings}}}', cid]).stdout)
        receipt['settings'] = json.loads(psql("SELECT json_object_agg(name, setting || coalesce(unit, '')) FROM pg_settings WHERE name IN "
            "('shared_buffers','work_mem','jit','max_parallel_workers_per_gather','default_transaction_isolation');").stdout)
        started = time.monotonic()
        psql(SCHEMA, [('n', str(args.operations))], timeout=1800)
        receipt['fixture_seconds'] = round(time.monotonic() - started, 1)
        receipt['fixture'] = json.loads(psql("""SELECT json_build_object(
          'operations', (SELECT count(*) FROM usage_operation), 'attempts', (SELECT count(*) FROM usage_attempt),
          'settled', (SELECT count(*) FROM usage_attempt WHERE state = 'settled'),
          'scripted_settled', (SELECT count(*) FROM usage_attempt a JOIN usage_lane l ON l.id = a.lane_id WHERE l.transport = 'scripted' AND state = 'settled'),
          'open_operations', (SELECT count(*) FROM usage_operation WHERE closed_to_new_at IS NULL),
          'possibly_sent', (SELECT count(*) FROM usage_attempt WHERE state IN ('dispatch_committed', 'uncertain')),
          'heavy_account_operations', (SELECT count(*) FROM usage_operation WHERE account_id = md5('account1')::uuid),
          'history_from', (SELECT min(dispatch_committed_at) FROM usage_attempt), 'history_to', (SELECT max(dispatch_committed_at) FROM usage_attempt),
          'database_bytes', pg_database_size('spec'))""").stdout)
        print(json.dumps(receipt['fixture']), flush=True)
        heavy = psql("SELECT md5('account1')::uuid").stdout.strip()
        typical = psql("SELECT md5('account2')::uuid").stdout.strip()
        receipt['accounts'] = {'heavy': heavy, 'typical': typical,
                               'typical_operations': int(psql(f"SELECT count(*) FROM usage_operation WHERE account_id = '{typical}'").stdout)}

        protected('platform initial mandatory publication', 'publish', LIVE, 'platform', 'platform', PLATFORM_MANDATORY, 0)
        protected('platform additive publication +18 (worst publication)', 'publish', LIVE, 'platform', 'platform', ADDITIVE, 1)
        protected('heavy account initial publication', 'publish', LIVE, 'account', heavy, ACCOUNT_BASE, 0)
        protected('heavy account additive publication +19', 'publish', LIVE, 'account', heavy, ACCOUNT_ADDITIVE, 1)
        protected('typical account initial publication of 20 rules', 'publish', LIVE, 'account', typical, ACCOUNT_BASE + ACCOUNT_ADDITIVE, 0)
        audit('platform after publication', LIVE, 'platform', 'platform')
        audit('heavy account', LIVE, 'account', heavy)
        audit('typical account', LIVE, 'account', typical)
        lifetime = psql("""SELECT (SELECT b.debit_microusd FROM usage_rule_bucket b JOIN usage_rule_total t ON t.id = b.rule_id
          WHERE t.scope_kind = 'platform' AND t.rule_key = 'platform-lifetime'),
          (SELECT sum(ceil(actual_usd * 1000000)) FROM usage_attempt WHERE state = 'settled')""").stdout.strip().split('|')
        checked('platform lifetime pools live-transport facts only (scripted excluded)', lifetime[0] != lifetime[1], lifetime)

        # Negative controls: a deliberately wrong reconstruction never reaches the projection.
        all_account = ACCOUNT_BASE + ACCOUNT_ADDITIVE
        psql(f"UPDATE usage_rule_total SET status = 'faulted' WHERE scope_kind = 'account' AND scope_key = '{heavy}'")
        for label, corrupt in [
            ('omitted bucket', "DELETE FROM c_bucket WHERE ctid = (SELECT ctid FROM c_bucket WHERE k = 'rolling-hour' ORDER BY b DESC LIMIT 1);"),
            ('incorrect bucket amount', "UPDATE c_bucket SET debit = debit + 1 WHERE ctid = (SELECT ctid FROM c_bucket WHERE k = 'week' LIMIT 1);"),
            ('extra bucket', "INSERT INTO c_bucket VALUES ('sponsored-lifetime', timestamptz '2001-01-01 00:00:00+00', 1);"),
            ('incorrect held', "UPDATE c_held SET held = held + 1 WHERE k = 'text-lifetime';"),
            ('omitted rule', "DELETE FROM c_held WHERE k = 'narrow-lifetime';"),
        ]:
            protected(f'heavy account repair with {label}', 'repair', LIVE, 'account', heavy, all_account, 2, corrupt=corrupt, expect_ok=False)
        protected('heavy account repair (20 rules)', 'repair', LIVE, 'account', heavy, all_account, 2)
        audit('heavy account after repair', LIVE, 'account', heavy)

        psql("UPDATE usage_rule_total SET status = 'faulted' WHERE scope_kind = 'platform'")
        protected('platform repair of all 20 rules (worst repair)', 'repair', LIVE, 'platform', 'platform', PLATFORM_MANDATORY + ADDITIVE, 2)
        audit('platform after repair', LIVE, 'platform', 'platform')

        # Induced timeout while a legitimate settlement waits for the finance lock.
        psql("UPDATE usage_rule_total SET status = 'faulted' WHERE scope_kind = 'platform'")
        target = psql("""SELECT a.id FROM usage_attempt a JOIN usage_operation o ON o.id = a.operation_id
          WHERE a.state = 'dispatch_committed' AND o.account_id = md5('account1')::uuid AND o.lane_id = '00000000-0000-4000-8000-000000000001' LIMIT 1""").stdout.strip()
        if not target:
            target = psql("""SELECT a.id FROM usage_attempt a WHERE a.state = 'dispatch_committed'
              AND a.lane_id = '00000000-0000-4000-8000-000000000001' LIMIT 1""").stdout.strip()
        liability = lambda: psql(f"""SELECT json_build_object('state', a.state, 'reserved', a.reserved_microusd, 'op_held', op_held(a.operation_id),
          'observations', (SELECT count(*) FROM usage_observation WHERE attempt_id = a.id)) FROM usage_attempt a WHERE a.id = '{target}'""").stdout.strip()
        before = (state(), liability())
        settle = f"BEGIN; SELECT settle_attempt('{target}', 0.03700001, 'final-{target}'); COMMIT;"
        holder = {}

        def long_repair():
            holder['case'] = protected('platform repair exceeding the 5 s transaction budget', 'repair', LIVE, 'platform', 'platform',
                                       PLATFORM_MANDATORY + ADDITIVE, 2, sleep=10, expect_ok=False)
        thread = threading.Thread(target=long_repair)
        thread.start()
        time.sleep(1.0)
        t0 = time.monotonic()
        waiting = psql(settle, check=False)
        receipt['settlement_during_hold'] = {'exit': waiting.returncode, 'seconds': round(time.monotonic() - t0, 3),
                                             'stderr': waiting.stderr.strip()[-300:], 'stdout': waiting.stdout.strip()}
        checked('settlement waiting on the finance lock is refused at the 1 s lock policy, not queued',
                waiting.returncode != 0 and 'lock timeout' in waiting.stderr, receipt['settlement_during_hold'])
        thread.join()
        case = holder['case']
        checked('protected transaction terminated by transaction_timeout', 'transaction timeout' in case['stderr'], case['stderr'][-200:])
        after = (state(), liability())
        checked('timeout and refused settlement leave liability and projections unchanged', before == after, {'before': before, 'after': after})
        retried = psql(settle, check=False)
        replay = psql(settle, check=False)
        settled = json.loads(liability())
        receipt['settlement_after_timeout'] = {'retry': retried.stdout.strip(), 'replay': replay.stdout.strip(), 'attempt': settled}
        checked('authenticated settlement recovers once after the timeout', retried.returncode == 0 and 'settled' in retried.stdout
                and 'replay' in replay.stdout and settled['state'] == 'settled' and settled['observations'] == 1, receipt['settlement_after_timeout'])
        audit('heavy account maintained by the recovered settlement', LIVE, 'account', heavy)
        checked('faulted platform projections were skipped, not used', psql(
            "SELECT count(*) FROM usage_rule_total WHERE scope_kind = 'platform' AND status = 'faulted'").stdout.strip() == '20')
        protected('platform repair after recovered settlement', 'repair', LIVE, 'platform', 'platform', PLATFORM_MANDATORY + ADDITIVE, 2)
        audit('platform after final repair', LIVE, 'platform', 'platform')
        receipt['final_state'] = json.loads(state())
    except Exception as error:
        receipt['aborted'] = repr(error)[-2000:]
        raise
    finally:
        removed = run(['docker', 'rm', '-f', '-v', cid], timeout=120, check=False)
        receipt['cleanup'] = {'removed': removed.returncode == 0}
        receipt['summary'] = {'checks': len(receipt['checks']), 'failed': [c['label'] for c in receipt['checks'] if not c['pass']]}
        if args.receipt:
            args.receipt.write_text(json.dumps(receipt, indent=1, default=str) + '\n')
        print(json.dumps(receipt['summary']))


if __name__ == '__main__':
    main()
