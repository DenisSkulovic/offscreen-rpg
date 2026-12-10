#!/usr/bin/env python3
"""USG-D01 E2 maintenance discriminator 10: protected snapshot reconstruction.

One owned, network-less, disposable PostgreSQL container. Reuses discriminator 09's
synthetic fixture, reconstruction SQL and independent raw-fact oracle unchanged; adds
the proposed fact epochs, maintenance receipts and staged rows. Not the Usage package,
its migrations, roles or a qualification suite.

Question: with the reconstruction moved off the finance lock into one bounded
REPEATABLE READ transaction, and a short separately locked activation that checks a
durable fact epoch, does platform and account maintenance complete at 1M historical
operations, does a settlement committed during reconstruction stay fast and make the
stale reconstruction unactivatable, and does activation fit the 5 s finance budget?
"""
import argparse
import hashlib
import importlib.util
import json
import pathlib
import re
import secrets
import subprocess
import threading
import time
import uuid

HERE = pathlib.Path(__file__).resolve().parent
_spec = importlib.util.spec_from_file_location('d09', HERE / 'maintenance-reconstruction-discriminator.py')
d09 = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(d09)

FINANCE_LOCK = d09.FINANCE_LOCK
BUILD_LOCK = 714092632
LIVE = d09.LIVE
RULE_COLUMNS = d09.RULE_COLUMNS
PLATFORM_ALL = d09.PLATFORM_MANDATORY + d09.ADDITIVE
ACCOUNT_ALL = d09.ACCOUNT_BASE + d09.ACCOUNT_ADDITIVE
run = d09.run

# Proposed additions on top of 09's schema: durable fact epochs on the existing lane and
# account anchors, maintenance receipts in usage_admin_action, staged/active/retired rows.
SCHEMA_10 = r'''
ALTER TABLE usage_lane ADD COLUMN fact_epoch bigint NOT NULL DEFAULT 0 CHECK (fact_epoch >= 0);
ALTER TABLE usage_account ADD COLUMN live_fact_epoch bigint NOT NULL DEFAULT 0 CHECK (live_fact_epoch >= 0),
  ADD COLUMN scripted_fact_epoch bigint NOT NULL DEFAULT 0 CHECK (scripted_fact_epoch >= 0);
ALTER TABLE usage_admin_action ADD COLUMN maintenance_id uuid REFERENCES usage_admin_action(id);
-- One terminal receipt (activation publish/repair or abandonment) per maintenance session.
CREATE UNIQUE INDEX usage_admin_action_terminal_idx ON usage_admin_action(maintenance_id) WHERE maintenance_id IS NOT NULL;
DO $$ DECLARE c text; BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'usage_rule_total'::regclass AND contype = 'u' LOOP
    EXECUTE format('ALTER TABLE usage_rule_total DROP CONSTRAINT %I', c); END LOOP; END $$;
ALTER TABLE usage_rule_total ADD COLUMN semantics jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN state text NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'staged', 'retired')),
  ADD COLUMN maintenance_id uuid REFERENCES usage_admin_action(id), ADD COLUMN snapshot_epoch bigint,
  ADD COLUMN expected_revision bigint, ADD COLUMN verification jsonb,
  ADD CONSTRAINT usage_rule_total_staged_check CHECK (state <> 'staged' OR (maintenance_id IS NOT NULL
    AND snapshot_epoch IS NOT NULL AND expected_revision IS NOT NULL AND verification IS NOT NULL));
CREATE UNIQUE INDEX usage_rule_total_active_idx ON usage_rule_total(lane_id, scope_kind, scope_key, rule_key) WHERE state = 'active';
CREATE UNIQUE INDEX usage_rule_total_staged_idx ON usage_rule_total(maintenance_id, lane_id, scope_kind, scope_key, rule_key)
  WHERE state = 'staged';

-- Every authoritative monetary-fact mutation advances the transport-wide epoch (all lanes
-- of the transport) and the operation's account epoch for that transport, atomically.
CREATE FUNCTION advance_fact_epochs(p_op uuid) RETURNS void LANGUAGE sql AS $$
  UPDATE usage_lane SET fact_epoch = fact_epoch + 1 WHERE transport =
    (SELECT l.transport FROM usage_operation o JOIN usage_lane l ON l.id = o.lane_id WHERE o.id = p_op);
  UPDATE usage_account a SET
    live_fact_epoch = live_fact_epoch + CASE WHEN x.transport = 'live' THEN 1 ELSE 0 END,
    scripted_fact_epoch = scripted_fact_epoch + CASE WHEN x.transport = 'scripted' THEN 1 ELSE 0 END
  FROM (SELECT o.account_id, l.transport FROM usage_operation o JOIN usage_lane l ON l.id = o.lane_id WHERE o.id = p_op) x
  WHERE a.id = x.account_id $$;

-- Settlement maintains only active valid rows, from their stored semantics (no policy read).
CREATE OR REPLACE FUNCTION settle_attempt(p_attempt uuid, p_actual numeric, p_digest text) RETURNS text LANGUAGE plpgsql AS $$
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
  FOR r IN SELECT t.id, t.semantics AS rule FROM usage_operation o
      JOIN usage_lane ol ON ol.id = o.lane_id
      JOIN usage_rule_total t ON t.state = 'active' AND t.status = 'valid'
        AND (t.scope_kind = 'platform' OR (t.scope_kind = 'account' AND t.scope_key = o.account_id::text))
      JOIN usage_lane pl ON pl.id = t.lane_id AND pl.transport = ol.transport
      WHERE o.id = v_op AND rule_matches(t.semantics, o.capability, o.route_id, o.provider_id, o.model_id, o.purpose)
  LOOP
    UPDATE usage_rule_total SET held_microusd = held_microusd + (v_after - v_before) WHERE id = r.id;
    INSERT INTO usage_rule_bucket VALUES (r.id, bucket_of(r.rule->>'wkind', (r.rule->>'anchor')::timestamptz,
        (r.rule->>'dur_s')::bigint, floor(extract(epoch FROM v_t) / 3600)::bigint, extract(epoch FROM v_t)), ceil(p_actual * 1000000))
      ON CONFLICT (rule_id, bucket_start) DO UPDATE SET debit_microusd = usage_rule_bucket.debit_microusd + excluded.debit_microusd;
  END LOOP;
  PERFORM advance_fact_epochs(v_op);
  RETURN 'settled';
END $$;
CREATE VIEW active_session AS SELECT s.* FROM usage_admin_action s
  WHERE s.kind = 'start_maintenance' AND NOT EXISTS (SELECT 1 FROM usage_admin_action t WHERE t.maintenance_id = s.id);
VACUUM ANALYZE;
'''

EPOCH = """(CASE WHEN :'scope_kind' = 'platform' THEN (SELECT fact_epoch FROM usage_lane WHERE id = :'lane'::uuid)
  ELSE (SELECT CASE (SELECT transport FROM usage_lane WHERE id = :'lane'::uuid) WHEN 'live' THEN live_fact_epoch
    ELSE scripted_fact_epoch END FROM usage_account WHERE id = nullif(:'scope_key', 'platform')::uuid) END)"""
SCOPE = "lane_id = :'lane'::uuid AND scope_kind = :'scope_kind' AND scope_key = :'scope_key'"
RULES = f"CREATE TEMP TABLE rules ON COMMIT DROP AS SELECT * FROM jsonb_to_recordset(:'rules'::jsonb) AS r({RULE_COLUMNS});"


def section(text, start, end):
    return text.split(start, 1)[1].split(end, 1)[0]


def build_script(corrupt=''):
    """Off-lock: one REPEATABLE READ transaction, build lock, 09 reconstruction + oracle, staged insert."""
    p09 = d09.protected_script('publish', corrupt)
    reconstruct = section(p09, '\\echo step reconstruct\n', '\\echo step oracle\n')
    compare = section(p09, '\\echo step compare\n', '\\echo step replace\n')
    return f"""\\timing on
\\echo step begin
BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL transaction_timeout = '120s';
SET LOCAL lock_timeout = '1s';
SET LOCAL work_mem = '64MB';
\\echo step identity
SELECT assert_zero(CASE WHEN pg_try_advisory_xact_lock({BUILD_LOCK}) THEN 0 ELSE 1 END, 'build lock free');
SELECT assert_zero(1 - (SELECT count(*) FROM active_session WHERE id = :'session'::uuid AND {SCOPE}), 'session active');
SELECT assert_zero(coalesce((SELECT max(revision) FROM usage_policy_revision WHERE {SCOPE}), 0) - :expected, 'expected revision');
SELECT assert_zero((SELECT count(*) FROM usage_rule_total WHERE maintenance_id = :'session'::uuid AND state = 'staged'), 'no prior stage');
CREATE TEMP TABLE snap ON COMMIT DROP AS SELECT {EPOCH} AS epoch;
{RULES}
\\echo step reconstruct
{reconstruct}
\\echo step oracle
{d09.ORACLE}
\\echo step compare
{compare}
\\echo step stage
INSERT INTO usage_rule_total(lane_id, scope_kind, scope_key, rule_key, semantics_digest, semantics, held_microusd, status,
    state, maintenance_id, snapshot_epoch, expected_revision, verification)
SELECT :'lane'::uuid, :'scope_kind', :'scope_key', r.k, r.digest, to_jsonb(r), c.held, 'valid', 'staged', :'session'::uuid,
  (SELECT epoch FROM snap), :expected, jsonb_build_object('held_rows', (SELECT count(*) FROM o_held),
    'bucket_rows', (SELECT count(*) FROM o_bucket), 'mismatches', 0)
FROM rules r JOIN c_held c USING (k);
INSERT INTO usage_rule_bucket SELECT t.id, c.b, c.debit FROM c_bucket c JOIN usage_rule_total t ON t.rule_key = c.k
  AND t.maintenance_id = :'session'::uuid AND t.state = 'staged' AND t.{SCOPE.replace(' AND ', ' AND t.')};
SELECT 'staged', (SELECT epoch FROM snap), (SELECT count(*) FROM usage_rule_total WHERE maintenance_id = :'session'::uuid AND state = 'staged'),
  (SELECT count(*) FROM usage_rule_bucket b JOIN usage_rule_total t ON t.id = b.rule_id WHERE t.maintenance_id = :'session'::uuid AND t.state = 'staged');
\\echo step commit
COMMIT;
"""


def activation_script(mode):
    receipt = ("""INSERT INTO usage_policy_revision SELECT :'lane'::uuid, :'scope_kind', :'scope_key', :expected + 1,
  coalesce((SELECT rules FROM latest_policy WHERE """ + SCOPE + """), '[]'::jsonb) || :'rules'::jsonb, clock_timestamp();
INSERT INTO usage_admin_action(id, kind, lane_id, scope_kind, scope_key, expected_revision, result_revision, resolution_evidence, created_at, maintenance_id)
VALUES (:'cmd'::uuid, 'publish_policy', :'lane'::uuid, :'scope_kind', :'scope_key', :expected, :expected + 1,
  jsonb_build_object('maintenance', :'session'), clock_timestamp(), :'session'::uuid);""" if mode == 'publish' else
               """INSERT INTO usage_admin_action(id, kind, lane_id, scope_kind, scope_key, expected_revision, result_revision, resolution_evidence, created_at, maintenance_id)
VALUES (:'cmd'::uuid, 'repair_projection', :'lane'::uuid, :'scope_kind', :'scope_key', :expected, :expected,
  jsonb_build_object('maintenance', :'session'), clock_timestamp(), :'session'::uuid);""")
    return f"""\\timing on
\\echo step begin
BEGIN;
SET LOCAL transaction_timeout = '5s';
SET LOCAL lock_timeout = '1s';
\\echo step lock
SELECT pg_advisory_xact_lock({FINANCE_LOCK});
\\echo step verify
SELECT assert_zero((SELECT count(*) FROM usage_admin_action WHERE id = :'cmd'::uuid), 'command id free');
SELECT assert_zero(1 - (SELECT count(*) FROM active_session WHERE id = :'session'::uuid), 'session active');
SELECT assert_zero((SELECT count(*) FROM usage_lane WHERE transport = (SELECT transport FROM usage_lane WHERE id = :'lane'::uuid)) - 1,
  'single lane of transport');
SELECT assert_zero(coalesce((SELECT max(revision) FROM usage_policy_revision WHERE {SCOPE}), 0) - :expected, 'expected revision');
{RULES}
SELECT assert_zero((SELECT count(*) FROM rules r WHERE NOT EXISTS (SELECT 1 FROM usage_rule_total t WHERE t.maintenance_id = :'session'::uuid
    AND t.state = 'staged' AND t.{SCOPE.replace(' AND ', ' AND t.')} AND t.rule_key = r.k AND t.semantics_digest = r.digest
    AND t.expected_revision = :expected AND t.verification IS NOT NULL))
  + (SELECT count(*) FROM usage_rule_total t WHERE t.maintenance_id = :'session'::uuid AND t.state = 'staged'
    AND t.rule_key NOT IN (SELECT k FROM rules)), 'complete verified stage');
SELECT assert_zero((SELECT count(*) FROM usage_rule_total t WHERE t.maintenance_id = :'session'::uuid AND t.state = 'staged'
  AND t.snapshot_epoch IS DISTINCT FROM {EPOCH}), 'fresh epoch');
\\echo step switch
UPDATE usage_rule_total SET state = 'retired' WHERE state = 'active' AND {SCOPE} AND rule_key IN (SELECT k FROM rules);
UPDATE usage_rule_total SET state = 'active' WHERE maintenance_id = :'session'::uuid AND state = 'staged';
\\echo step receipt
{receipt}
\\echo step commit
COMMIT;
"""


START = f"""BEGIN; SET LOCAL transaction_timeout = '5s'; SET LOCAL lock_timeout = '1s';
SELECT pg_advisory_xact_lock({FINANCE_LOCK});
SELECT assert_zero((SELECT count(*) FROM active_session), 'no active maintenance');
SELECT assert_zero((SELECT count(*) FROM usage_admin_action WHERE id = :'session'::uuid), 'command id free');
INSERT INTO usage_admin_action(id, kind, lane_id, scope_kind, scope_key, expected_revision, result_revision, resolution_evidence, created_at)
VALUES (:'session'::uuid, 'start_maintenance', :'lane'::uuid, :'scope_kind', :'scope_key', :expected, NULL,
  jsonb_build_object('operation', :'op', 'rules', (SELECT jsonb_agg(x->>'digest') FROM jsonb_array_elements(:'rules'::jsonb) x)), clock_timestamp());
COMMIT;"""
ABANDON = f"""BEGIN; SET LOCAL transaction_timeout = '5s'; SET LOCAL lock_timeout = '1s';
SELECT pg_advisory_xact_lock({FINANCE_LOCK});
SELECT assert_zero(1 - (SELECT count(*) FROM active_session WHERE id = :'session'::uuid), 'session active');
INSERT INTO usage_admin_action(id, kind, lane_id, scope_kind, scope_key, expected_revision, result_revision, resolution_evidence, created_at, maintenance_id)
SELECT :'cmd'::uuid, 'abandon_maintenance', lane_id, scope_kind, scope_key, expected_revision, NULL, '{{}}'::jsonb, clock_timestamp(), id
FROM usage_admin_action WHERE id = :'session'::uuid;
COMMIT;"""
# Outside finance, only once builder custody is free: unreachable staged rows of terminated
# sessions and retired rows. Never facts, never an active row.
CLEANUP = f"""BEGIN; SET LOCAL transaction_timeout = '30s';
SELECT assert_zero(CASE WHEN pg_try_advisory_xact_lock({BUILD_LOCK}) THEN 0 ELSE 1 END, 'build lock free');
CREATE TEMP TABLE gone ON COMMIT DROP AS SELECT t.id FROM usage_rule_total t
  WHERE t.state = 'retired' OR (t.state = 'staged' AND NOT EXISTS (SELECT 1 FROM active_session s WHERE s.id = t.maintenance_id));
DELETE FROM usage_rule_bucket WHERE rule_id IN (SELECT id FROM gone);
DELETE FROM usage_rule_total WHERE id IN (SELECT id FROM gone);
SELECT 'cleaned', (SELECT count(*) FROM gone);
COMMIT;"""


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--image', default='postgres:18.7-trixie')
    parser.add_argument('--operations', type=int, default=1_000_000)
    parser.add_argument('--receipt', type=pathlib.Path)
    args = parser.parse_args()
    receipt = {'question': __doc__.strip().split('\n\n')[2], 'operations': args.operations, 'cases': [], 'checks': [],
               'not_run': [], 'resources': []}
    image = run(['docker', 'image', 'inspect', '--format', '{{.Id}}', args.image]).stdout.strip()
    receipt['image'] = {'ref': args.image, 'id': image}
    receipt['specimen_sha256'] = hashlib.sha256(pathlib.Path(__file__).read_bytes()).hexdigest()
    receipt['reused_09_sha256'] = hashlib.sha256((HERE / 'maintenance-reconstruction-discriminator.py').read_bytes()).hexdigest()
    suffix = secrets.token_hex(4)
    cid = run(['docker', 'run', '--pull=never', '--detach', '--rm', '--name', 'usg-e2-snap-' + suffix,
               '--label', 'offscreen.specimen=usg-e2-snap-' + suffix, '--network', 'none', '--cpus', '2',
               '--memory', '2g', '--pids-limit', '128', '--shm-size', '256m',
               '-e', 'POSTGRES_PASSWORD=' + secrets.token_urlsafe(24), image], timeout=60).stdout.strip()
    print('owned container', cid, flush=True)

    def psql(script, variables=(), timeout=600, check=True):
        cmd = ['docker', 'exec', '-i', cid, 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'spec']
        for name, value in variables:
            cmd += ['-v', f'{name}={value}']
        return run(cmd, data=script, timeout=timeout, check=check)

    def q(sql):
        return psql(sql).stdout.strip()

    def checked(case, label, ok, detail=None):
        receipt['checks'].append({'case': case, 'label': label, 'pass': bool(ok), 'detail': detail})
        print(('PASS ' if ok else 'FAIL ') + f'[{case}] {label}', detail if detail is not None else '', flush=True)

    def not_run(case, why):
        receipt['not_run'].append({'case': case, 'why': why})
        print(f'NOT RUN [{case}] {why}', flush=True)

    class Sampler:
        """docker stats while a build runs; peak memory and CPU."""
        def __init__(self, label):
            self.label, self.stop, self.samples = label, threading.Event(), []
            self.thread = threading.Thread(target=self.loop, daemon=True)

        def loop(self):
            while not self.stop.is_set():
                out = run(['docker', 'stats', '--no-stream', '--format', '{{.MemUsage}}|{{.CPUPerc}}', cid], timeout=30, check=False)
                if out.returncode == 0 and out.stdout.strip():
                    self.samples.append(out.stdout.strip())

        def __enter__(self):
            self.thread.start()
            return self

        def __exit__(self, *exc):
            self.stop.set()
            self.thread.join()
            receipt['resources'].append({'label': self.label, 'samples': self.samples})

    def timed(name, script, variables, case):
        temp_before = int(q("SELECT temp_bytes FROM pg_stat_database WHERE datname = 'spec'"))
        started = time.monotonic()
        result = psql(script, variables, check=False)
        wall = time.monotonic() - started
        steps, step, lock_held = {}, None, 0.0
        for line in result.stdout.splitlines():
            if line.startswith('step '):
                step = line[5:]
                continue
            m = re.match(r'Time: ([0-9.]+) ms', line)
            if m:
                ms = float(m.group(1))
                steps[step] = round(steps.get(step, 0.0) + ms, 3)
                if step not in ('begin', 'lock', None):
                    lock_held += ms
        record = {'case': case, 'name': name, 'exit': result.returncode, 'steps_ms': steps,
                  'statement_ms_total': round(sum(steps.values()), 3), 'after_lock_ms': round(lock_held, 3),
                  'client_wall_s': round(wall, 3), 'temp_bytes': int(q("SELECT temp_bytes FROM pg_stat_database WHERE datname = 'spec'")) - temp_before,
                  'stderr': result.stderr.strip()[-500:],
                  'outputs': [l for l in result.stdout.splitlines() if not l.startswith(('Time:', 'step '))][-6:]}
        receipt['cases'].append(record)
        print(json.dumps(record), flush=True)
        return record

    def scope_vars(scope_kind, scope_key, expected, rules, session):
        return [('lane', LIVE), ('scope_kind', scope_kind), ('scope_key', scope_key), ('expected', str(expected)),
                ('rules', json.dumps(rules)), ('session', session), ('cmd', str(uuid.uuid4())), ('op', 'publish')]

    def prepare(scope_kind, scope_key, policy_rules):
        """Independent precondition, set directly by the harness (not the mechanism under test)."""
        for s in q("SELECT id FROM active_session").splitlines():
            psql(ABANDON, [('session', s), ('cmd', str(uuid.uuid4()))])
        psql(CLEANUP)
        psql(f"""BEGIN; SELECT pg_advisory_xact_lock({FINANCE_LOCK});
          DELETE FROM usage_rule_bucket WHERE rule_id IN (SELECT id FROM usage_rule_total WHERE lane_id = '{LIVE}'
            AND scope_kind = '{scope_kind}' AND scope_key = '{scope_key}');
          DELETE FROM usage_rule_total WHERE lane_id = '{LIVE}' AND scope_kind = '{scope_kind}' AND scope_key = '{scope_key}';
          DELETE FROM usage_policy_revision WHERE lane_id = '{LIVE}' AND scope_kind = '{scope_kind}' AND scope_key = '{scope_key}';
          COMMIT;""")
        if policy_rules is not None:
            psql(f"""INSERT INTO usage_policy_revision VALUES ('{LIVE}', '{scope_kind}', '{scope_key}', 1, :'rules'::jsonb, clock_timestamp())""",
                 [('rules', json.dumps(policy_rules))])
        state = q(f"""SELECT (SELECT count(*) FROM active_session), (SELECT count(*) FROM usage_rule_total WHERE lane_id = '{LIVE}'
          AND scope_kind = '{scope_kind}' AND scope_key = '{scope_key}'), coalesce((SELECT max(revision) FROM usage_policy_revision
          WHERE lane_id = '{LIVE}' AND scope_kind = '{scope_kind}' AND scope_key = '{scope_key}'), 0)""")
        return state == f"0|0|{0 if policy_rules is None else 1}"

    def start(case, scope_kind, scope_key, expected, rules):
        session = str(uuid.uuid4())
        out = psql(START, scope_vars(scope_kind, scope_key, expected, rules, session), check=False)
        ok = out.returncode == 0
        if not ok:
            not_run(case, 'maintenance start failed: ' + out.stderr.strip()[-200:])
        return session if ok else None

    def build(case, name, scope_kind, scope_key, expected, rules, session, corrupt=''):
        with Sampler(f'{case}: {name}'):
            return timed(name, build_script(corrupt), scope_vars(scope_kind, scope_key, expected, rules, session), case)

    def activate(case, name, mode, scope_kind, scope_key, expected, rules, session):
        return timed(name, activation_script(mode), scope_vars(scope_kind, scope_key, expected, rules, session), case)

    def staged(session):
        return q(f"""SELECT (SELECT count(*) FROM usage_rule_total WHERE maintenance_id = '{session}' AND state = 'staged'),
          (SELECT count(*) FROM usage_rule_bucket b JOIN usage_rule_total t ON t.id = b.rule_id WHERE t.maintenance_id = '{session}' AND t.state = 'staged')""")

    def audit(case, label, scope_kind, scope_key, expect_rules):
        out = psql(d09.AUDIT.replace("AND t.status = 'valid'", "AND t.status = 'valid' AND t.state = 'active'"),
                   [('lane', LIVE), ('scope_kind', scope_kind), ('scope_key', scope_key)]).stdout.strip().splitlines()[-1]
        rules_n, held_bad, bucket_bad = (int(x) for x in out.split('|'))
        checked(case, f'audit {label}: active projections equal raw facts', rules_n == expect_rules and held_bad == 0 and bucket_bad == 0,
                {'rules': rules_n, 'held_mismatch': held_bad, 'bucket_mismatch': bucket_bad})

    used = set()

    def target(account_clause):
        row = q(f"""SELECT a.id FROM usage_attempt a JOIN usage_operation o ON o.id = a.operation_id
          WHERE a.state IN ('dispatch_committed', 'uncertain') AND o.lane_id = '{LIVE}' AND {account_clause}
            AND a.id NOT IN ({','.join("'" + u + "'" for u in used) or "'00000000-0000-0000-0000-000000000000'"})
          ORDER BY a.id LIMIT 1""")
        used.add(row)
        return row

    def settle(attempt):
        t0 = time.monotonic()
        out = psql(f"\\timing on\nBEGIN; SELECT settle_attempt('{attempt}', 0.03700001, 'final-{attempt}'); COMMIT;", check=False)
        server = sum(float(m) for m in re.findall(r'Time: ([0-9.]+) ms', out.stdout))
        return {'exit': out.returncode, 'client_s': round(time.monotonic() - t0, 3), 'server_ms': round(server, 3),
                'result': [l for l in out.stdout.splitlines() if not l.startswith('Time:')], 'stderr': out.stderr.strip()[-200:],
                'ended_at': time.monotonic()}

    def epochs(account):
        return q(f"SELECT (SELECT fact_epoch FROM usage_lane WHERE id = '{LIVE}'), (SELECT live_fact_epoch FROM usage_account WHERE id = '{account}')")

    try:
        for _ in range(60):
            if run(['docker', 'exec', cid, 'pg_isready', '-U', 'postgres'], timeout=5, check=False).returncode == 0:
                break
            time.sleep(1)
        time.sleep(2)
        run(['docker', 'exec', cid, 'psql', '-X', '-qAt', '-U', 'postgres', '-c', 'CREATE DATABASE spec'], timeout=30)
        receipt['version'] = q('SELECT version();')
        receipt['limits'] = json.loads(run(['docker', 'inspect', '--format',
            '{"network":"{{.HostConfig.NetworkMode}}","nano_cpus":{{.HostConfig.NanoCpus}},"memory":{{.HostConfig.Memory}},"ports":{{json .HostConfig.PortBindings}}}', cid]).stdout)
        receipt['settings'] = json.loads(q("SELECT json_object_agg(name, setting || coalesce(unit, '')) FROM pg_settings WHERE name IN "
            "('shared_buffers','work_mem','jit','max_parallel_workers_per_gather','default_transaction_isolation');"))
        started = time.monotonic()
        psql(d09.SCHEMA, [('n', str(args.operations))], timeout=1800)
        psql(SCHEMA_10)
        receipt['fixture_seconds'] = round(time.monotonic() - started, 1)
        receipt['fixture'] = json.loads(q("""SELECT json_build_object('operations', (SELECT count(*) FROM usage_operation),
          'attempts', (SELECT count(*) FROM usage_attempt), 'settled', (SELECT count(*) FROM usage_attempt WHERE state = 'settled'),
          'possibly_sent', (SELECT count(*) FROM usage_attempt WHERE state IN ('dispatch_committed', 'uncertain')),
          'heavy_account_operations', (SELECT count(*) FROM usage_operation WHERE account_id = md5('account1')::uuid),
          'database_bytes', pg_database_size('spec'))"""))
        print(json.dumps(receipt['fixture']), flush=True)
        heavy, typical = q("SELECT md5('account1')::uuid"), q("SELECT md5('account2')::uuid")
        receipt['accounts'] = {'heavy': heavy, 'typical': typical}

        def case_flow(case, scope_kind, scope_key, policy, mode, expected, rules, settle_during=None):
            """Prepare, start, build, optionally settle during build, activate. Returns (session, build, activation)."""
            if not prepare(scope_kind, scope_key, policy):
                not_run(case, 'independent precondition not established')
                return None, None, None
            session = start(case, scope_kind, scope_key, expected, rules)
            if session is None:
                return None, None, None
            return session, build(case, f'{case} build', scope_kind, scope_key, expected, rules, session), None

        # 1. Platform mandatory initialization (no platform policy yet).
        c = '1 platform mandatory initialization'
        session, b, _ = case_flow(c, 'platform', 'platform', None, 'publish', 0, d09.PLATFORM_MANDATORY)
        if b is not None:
            checked(c, 'off-lock build verified and staged', b['exit'] == 0 and 'commit' in b['steps_ms'], b['steps_ms'])
            receipt[c] = {'stage': staged(session)}
            a = activate(c, f'{c} activation', 'publish', 'platform', 'platform', 0, d09.PLATFORM_MANDATORY, session)
            checked(c, 'activation committed within the 5 s finance budget', a['exit'] == 0 and 'commit' in a['steps_ms'], a['after_lock_ms'])
            audit(c, 'platform mandatory', 'platform', 'platform', 2)

        # 2. Worst supported platform repair: 20 effective rules, every projection missing.
        c = '2 platform 20-rule repair'
        session, b, _ = case_flow(c, 'platform', 'platform', PLATFORM_ALL, 'repair', 1, PLATFORM_ALL)
        if b is not None:
            checked(c, 'off-lock build verified and staged', b['exit'] == 0 and 'commit' in b['steps_ms'], b['steps_ms'])
            receipt[c] = {'stage': staged(session)}
            a = activate(c, f'{c} activation', 'repair', 'platform', 'platform', 1, PLATFORM_ALL, session)
            checked(c, 'activation committed within the 5 s finance budget', a['exit'] == 0 and 'commit' in a['steps_ms'], a['after_lock_ms'])
            audit(c, 'platform 20 rules', 'platform', 'platform', 20)

        # 3/4. Settlement commits during the platform rebuild; stale activation refused; fresh rebuild activates.
        c = '3 late settlement during platform rebuild'
        if not prepare('platform', 'platform', PLATFORM_ALL):
            not_run(c, 'independent precondition not established')
            not_run('4 fresh rebuild after settlement', 'depends on case 3 precondition')
        else:
            session = start(c, 'platform', 'platform', 1, PLATFORM_ALL)
            if session is not None:
                attempt = target('true')
                before = epochs(heavy)
                holder, second = {}, {}

                def builder():
                    holder['build'] = build(c, f'{c} build', 'platform', 'platform', 1, PLATFORM_ALL, session)
                    holder['ended_at'] = time.monotonic()
                thread = threading.Thread(target=builder)
                thread.start()
                holding = False
                for _ in range(600):
                    if q(f"SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND objid = {BUILD_LOCK} AND granted") == '1':
                        holding = True
                        break
                    if not thread.is_alive():
                        break
                    time.sleep(0.1)
                time.sleep(1.0)
                receipt[c + ' interleaving'] = {'builder_observed_holding_lock': holding, 'builder_alive': thread.is_alive()}
                if not (holding and thread.is_alive()):
                    not_run(c, 'builder finished before the interleaving could be placed; concurrency checks incomplete')
                second['build'] = timed(f'{c} concurrent second builder', build_script(),
                                        scope_vars('platform', 'platform', 1, PLATFORM_ALL, session), c)
                settled = settle(attempt)
                thread.join()
                receipt[c] = {'settlement': settled, 'epochs_before': before, 'epochs_after': epochs(heavy), 'stage': staged(session)}
                b = holder['build']
                checked(c, 'second concurrent builder refused by the build lock', second['build']['exit'] != 0
                        and 'build lock free' in second['build']['stderr'], second['build']['stderr'][-120:])
                checked(c, 'settlement committed while the rebuild was running, without waiting for it',
                        settled['exit'] == 0 and 'settled' in ''.join(settled['result']) and settled['ended_at'] < holder['ended_at'],
                        {k: settled[k] for k in ('client_s', 'server_ms', 'result')})
                checked(c, 'stale build still verified and staged', b['exit'] == 0 and 'commit' in b['steps_ms'], b['steps_ms'])
                a = activate(c, f'{c} stale activation', 'repair', 'platform', 'platform', 1, PLATFORM_ALL, session)
                checked(c, 'activation refuses the stale epoch and writes nothing', a['exit'] != 0 and 'fresh epoch' in a['stderr']
                        and q("SELECT count(*) FROM usage_rule_total WHERE scope_kind = 'platform' AND state = 'active'") == '0', a['stderr'][-150:])
                psql(ABANDON, [('session', session), ('cmd', str(uuid.uuid4()))])
                cleaned = psql(CLEANUP).stdout.strip()
                checked(c, 'abandonment then cleanup reclaims the stale stage', staged(session) == '0|0', cleaned)
                c4 = '4 fresh rebuild after settlement'
                session = start(c4, 'platform', 'platform', 1, PLATFORM_ALL)
                if session is not None:
                    b = build(c4, f'{c4} build', 'platform', 'platform', 1, PLATFORM_ALL, session)
                    checked(c4, 'fresh build verified and staged', b['exit'] == 0 and 'commit' in b['steps_ms'], b['steps_ms'])
                    a = activate(c4, f'{c4} activation', 'repair', 'platform', 'platform', 1, PLATFORM_ALL, session)
                    checked(c4, 'fresh activation committed within the 5 s finance budget', a['exit'] == 0 and 'commit' in a['steps_ms'], a['after_lock_ms'])
                    audit(c4, 'platform after settlement and fresh rebuild', 'platform', 'platform', 20)

        # 5. Corrupted reconstruction never stages (heavy account, 20 rules).
        for label, corrupt in [
            ('omitted bucket', "DELETE FROM c_bucket WHERE ctid = (SELECT ctid FROM c_bucket WHERE k = 'rolling-hour' ORDER BY b DESC LIMIT 1);"),
            ('incorrect bucket amount', "UPDATE c_bucket SET debit = debit + 1 WHERE ctid = (SELECT ctid FROM c_bucket WHERE k = 'week' LIMIT 1);"),
        ]:
            c = f'5 heavy account build with {label}'
            if not prepare('account', heavy, ACCOUNT_ALL):
                not_run(c, 'independent precondition not established')
                continue
            session = start(c, 'account', heavy, 1, ACCOUNT_ALL)
            if session is None:
                continue
            b = build(c, f'{c} build', 'account', heavy, 1, ACCOUNT_ALL, session, corrupt=corrupt)
            checked(c, 'comparison refuses completion and nothing is staged', b['exit'] != 0 and 'comparison refused' in b['stderr']
                    and staged(session) == '0|0', b['stderr'][-120:])
            a = activate(c, f'{c} activation attempt', 'repair', 'account', heavy, 1, ACCOUNT_ALL, session)
            checked(c, 'activation without a verified stage refuses', a['exit'] != 0 and 'complete verified stage' in a['stderr'], a['stderr'][-120:])

        # 6a. A limit-only revision published during maintenance invalidates the build.
        c = '6a limit-only revision during maintenance'
        if not prepare('account', heavy, ACCOUNT_ALL):
            not_run(c, 'independent precondition not established')
        else:
            session = start(c, 'account', heavy, 1, ACCOUNT_ALL)
            if session is not None:
                b = build(c, f'{c} build', 'account', heavy, 1, ACCOUNT_ALL, session)
                limit_only = [dict(r, limit=1234) for r in ACCOUNT_ALL]
                psql(f"""BEGIN; SELECT pg_advisory_xact_lock({FINANCE_LOCK});
                  INSERT INTO usage_policy_revision VALUES ('{LIVE}', 'account', '{heavy}', 2, :'rules'::jsonb, clock_timestamp()); COMMIT;""",
                     [('rules', json.dumps(limit_only))])
                a = activate(c, f'{c} activation', 'repair', 'account', heavy, 1, ACCOUNT_ALL, session)
                checked(c, 'build staged, then activation refuses the changed revision', b['exit'] == 0 and a['exit'] != 0
                        and 'expected revision' in a['stderr'], a['stderr'][-120:])

        # 6b. Abandoned maintenance never activates, even with a verified stage.
        c = '6b abandoned maintenance'
        if not prepare('account', heavy, ACCOUNT_ALL):
            not_run(c, 'independent precondition not established')
        else:
            session = start(c, 'account', heavy, 1, ACCOUNT_ALL)
            if session is not None:
                b = build(c, f'{c} build', 'account', heavy, 1, ACCOUNT_ALL, session)
                psql(ABANDON, [('session', session), ('cmd', str(uuid.uuid4()))])
                a = activate(c, f'{c} activation', 'repair', 'account', heavy, 1, ACCOUNT_ALL, session)
                checked(c, 'verified stage of an abandoned session refuses activation', b['exit'] == 0 and a['exit'] != 0
                        and 'session active' in a['stderr'], a['stderr'][-120:])

        # 8a. Unrelated-account mutation leaves the account fence fresh.
        c = '8a unrelated-account settlement'
        if not prepare('account', typical, ACCOUNT_ALL):
            not_run(c, 'independent precondition not established')
        else:
            session = start(c, 'account', typical, 1, ACCOUNT_ALL)
            if session is not None:
                b = build(c, f'{c} build', 'account', typical, 1, ACCOUNT_ALL, session)
                before = epochs(typical)
                s = settle(target(f"o.account_id NOT IN ('{heavy}', '{typical}')"))
                after = epochs(typical)
                a = activate(c, f'{c} activation', 'repair', 'account', typical, 1, ACCOUNT_ALL, session)
                receipt[c] = {'settlement': s, 'epochs_before': before, 'epochs_after': after}
                checked(c, 'platform epoch advanced, account epoch unchanged, activation succeeds', s['exit'] == 0
                        and before.split('|')[0] != after.split('|')[0] and before.split('|')[1] == after.split('|')[1]
                        and a['exit'] == 0, {'before': before, 'after': after, 'activation': a['stderr'][-100:]})
                audit(c, 'typical account', 'account', typical, 20)

        # 8b. Same-account mutation makes the account reconstruction stale.
        c = '8b same-account settlement'
        if not prepare('account', heavy, ACCOUNT_ALL):
            not_run(c, 'independent precondition not established')
        else:
            session = start(c, 'account', heavy, 1, ACCOUNT_ALL)
            if session is not None:
                b = build(c, f'{c} build', 'account', heavy, 1, ACCOUNT_ALL, session)
                before = epochs(heavy)
                s = settle(target(f"o.account_id = '{heavy}'"))
                after = epochs(heavy)
                a = activate(c, f'{c} activation', 'repair', 'account', heavy, 1, ACCOUNT_ALL, session)
                receipt[c] = {'settlement': s, 'epochs_before': before, 'epochs_after': after}
                checked(c, 'account epoch advanced and activation refuses the stale epoch', s['exit'] == 0 and b['exit'] == 0
                        and before.split('|')[1] != after.split('|')[1] and a['exit'] != 0 and 'fresh epoch' in a['stderr'],
                        {'before': before, 'after': after, 'activation': a['stderr'][-100:]})

        receipt['final'] = q("""SELECT json_build_object('active', (SELECT count(*) FROM usage_rule_total WHERE state = 'active'),
          'staged', (SELECT count(*) FROM usage_rule_total WHERE state = 'staged'), 'sessions_active', (SELECT count(*) FROM active_session),
          'settled', (SELECT count(*) FROM usage_attempt WHERE state = 'settled'))""")
    except Exception as error:
        receipt['aborted'] = repr(error)[-2000:]
        raise
    finally:
        removed = run(['docker', 'rm', '-f', '-v', cid], timeout=120, check=False)
        receipt['cleanup'] = {'removed': removed.returncode == 0}
        receipt['summary'] = {'checks': len(receipt['checks']), 'passed': sum(c['pass'] for c in receipt['checks']),
                              'failed': [f"[{c['case']}] {c['label']}" for c in receipt['checks'] if not c['pass']],
                              'not_run': receipt['not_run']}
        if args.receipt:
            args.receipt.write_text(json.dumps(receipt, indent=1, default=str) + '\n')
        print(json.dumps(receipt['summary']))


if __name__ == '__main__':
    main()
