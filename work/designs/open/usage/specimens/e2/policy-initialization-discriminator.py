#!/usr/bin/env python3
"""USG-D01 E2 discriminator 06: concurrent policy initialization. Scratch derivative.
Loads SCHEMA and run() from the frozen parent policy-discriminator.py beside this file.
Synthetic SQL only. No repo edits, provider calls, network or ports.
"""
import argparse
import hashlib
import importlib.util
import json
import pathlib
import queue
import re
import secrets
import subprocess
import threading
import time
import uuid

PARENT_SHA = '341760667788a7adab9a0b510a422720e65eb208792e4d9a4305f4929ce5e8df'
HERE = pathlib.Path(__file__).resolve().parent
parent_path = HERE / 'policy-discriminator.py'
assert hashlib.sha256(parent_path.read_bytes()).hexdigest() == PARENT_SHA, 'parent specimen changed'
spec = importlib.util.spec_from_file_location('parent', parent_path)
parent = importlib.util.module_from_spec(spec)
spec.loader.exec_module(parent)
run = parent.run

LOCK = 'SELECT pg_advisory_xact_lock(714092631);'
DEF = "ROW(10,'platform',0,'{\"capability\":\"text\"}','rolling',86400,NULL,NULL)::rule_projection"

EXTENSION = r'''
-- Ninth effective rule, as added by the parent's run (quiescent here).
INSERT INTO rule_projection VALUES(9,'platform',0,'{"capability":"image"}','rolling',86400,NULL,NULL);
SELECT initialize_rule(9);
-- Scratch representation change: staged baseline lives in rule_bucket under a rule id that has
-- no rule_projection row yet, so activation can touch delta keys only.
ALTER TABLE rule_bucket DROP CONSTRAINT rule_bucket_rule_id_fkey;
CREATE TABLE policy_state(one bool PRIMARY KEY DEFAULT true CHECK(one), fin_rev bigint NOT NULL, policy_rev bigint NOT NULL);
INSERT INTO policy_state VALUES(true,0,1);
CREATE TABLE pending(gen int PRIMARY KEY, def rule_projection NOT NULL, expected_policy_rev bigint NOT NULL, status text NOT NULL);
CREATE TABLE pending_held(gen int PRIMARY KEY, delta numeric NOT NULL);
CREATE TABLE pending_delta(gen int, bucket timestamptz, debit numeric NOT NULL, PRIMARY KEY(gen,bucket));
-- Written only by reconstruction, never by writers.
CREATE TABLE pending_build(gen int PRIMARY KEY, base_held numeric NOT NULL, captured_fin_rev bigint NOT NULL, complete bool NOT NULL);
CREATE SEQUENCE writer_refused;

CREATE FUNCTION register_pending(g int,d rule_projection) RETURNS void LANGUAGE sql AS $$
 INSERT INTO pending SELECT g,d,policy_rev,'pending' FROM policy_state;
 INSERT INTO pending_held VALUES(g,0);
$$;
-- Caller holds the finance lock.
CREATE FUNCTION pending_transition(p_id bigint,acct int,action text,amount numeric DEFAULT NULL) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE before_h numeric; after_h numeric; stamp timestamptz; p pending%ROWTYPE;
BEGIN
 SELECT coalesce((SELECT held FROM op_totals(p_id)),0) INTO before_h;
 IF NOT policy_transition(p_id,acct,action,amount) THEN RETURN false; END IF;
 SELECT held INTO STRICT after_h FROM op_totals(p_id);
 UPDATE policy_state SET fin_rev=fin_rev+1;
 FOR p IN SELECT * FROM pending WHERE status='pending' AND rule_match(pending.def,acct,p_id) ORDER BY gen LOOP
  UPDATE pending_held SET delta=delta+after_h-before_h WHERE gen=p.gen;
  IF action='settle' THEN
   SELECT sent_at INTO STRICT stamp FROM att WHERE id=p_id;
   INSERT INTO pending_delta VALUES(p.gen,bucket_of(p.def,stamp),ceil(amount*1000000))
   ON CONFLICT(gen,bucket) DO UPDATE SET debit=pending_delta.debit+excluded.debit;
  END IF;
 END LOOP;
 RETURN true;
END $$;
CREATE FUNCTION writer_step(p_id bigint,acct int,action text,amount numeric DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT pending_transition(p_id,acct,action,amount) THEN PERFORM nextval('writer_refused'); END IF; END $$;
-- Reconstruction. Run inside REPEATABLE READ, without the finance lock.
CREATE FUNCTION build(g int,p_complete bool DEFAULT true) RETURNS void LANGUAGE plpgsql AS $$
DECLARE d rule_projection;
BEGIN
 d:=(SELECT def FROM pending WHERE gen=g);
 IF d IS NOT DISTINCT FROM NULL THEN RAISE EXCEPTION 'no pending generation'; END IF;
 INSERT INTO rule_bucket SELECT (d).id,bucket,coalesce(f.debit,0)-coalesce(x.debit,0)
  FROM bucket_facts(d) f FULL JOIN (SELECT bucket,debit FROM pending_delta WHERE gen=g) x USING(bucket);
 INSERT INTO pending_build SELECT g,held_facts(d)-(SELECT delta FROM pending_held WHERE gen=g),fin_rev,p_complete FROM policy_state;
END $$;
-- Delta activation. Caller holds the finance lock in a fresh READ COMMITTED transaction.
CREATE FUNCTION activate(g int,expected_rev bigint) RETURNS text LANGUAGE plpgsql AS $$
DECLARE p pending%ROWTYPE; b pending_build%ROWTYPE; r rule_projection; h numeric;
BEGIN
 SELECT * INTO p FROM pending WHERE gen=g AND status='pending'; IF NOT FOUND THEN RETURN 'wrong_generation'; END IF;
 IF expected_rev IS DISTINCT FROM p.expected_policy_rev OR expected_rev IS DISTINCT FROM (SELECT policy_rev FROM policy_state) THEN RETURN 'stale_policy_revision'; END IF;
 SELECT * INTO b FROM pending_build WHERE gen=g; IF NOT FOUND OR NOT b.complete THEN RETURN 'incomplete_build'; END IF;
 IF (SELECT count(*) FROM pending_delta WHERE gen=g)>1024 THEN RETURN 'delta_bound'; END IF;
 SELECT b.base_held+delta INTO STRICT h FROM pending_held WHERE gen=g; IF h<0 THEN RAISE EXCEPTION 'negative held'; END IF;
 -- rule_bucket CHECK(debit>=0) validates every touched key.
 INSERT INTO rule_bucket SELECT (p.def).id,bucket,debit FROM pending_delta WHERE gen=g
  ON CONFLICT(rule_id,bucket) DO UPDATE SET debit=rule_bucket.debit+excluded.debit;
 r:=p.def; r.held:=h;
 INSERT INTO rule_projection VALUES(r.*);
 UPDATE pending SET status='active' WHERE gen=g;
 UPDATE policy_state SET policy_rev=policy_rev+1;
 RETURN 'ok';
END $$;
-- Revision-only comparison path (H1): no deltas, publish only if nothing moved.
CREATE FUNCTION publish_fenced(g int) RETURNS text LANGUAGE plpgsql AS $$
DECLARE p pending%ROWTYPE; b pending_build%ROWTYPE; r rule_projection;
BEGIN
 SELECT * INTO STRICT p FROM pending WHERE gen=g AND status='pending';
 SELECT * INTO STRICT b FROM pending_build WHERE gen=g AND complete;
 IF p.expected_policy_rev<>(SELECT policy_rev FROM policy_state) THEN RETURN 'stale_policy_revision'; END IF;
 IF b.captured_fin_rev<>(SELECT fin_rev FROM policy_state) THEN RETURN 'stale_financial_revision'; END IF;
 r:=p.def; r.held:=b.base_held;
 INSERT INTO rule_projection VALUES(r.*);
 UPDATE pending SET status='active' WHERE gen=g;
 UPDATE policy_state SET policy_rev=policy_rev+1;
 RETURN 'ok';
END $$;
-- Fenced build stages raw snapshot facts (no pending deltas exist in that path).
CREATE FUNCTION build_fenced(g int,d rule_projection) RETURNS void LANGUAGE sql AS $$
 INSERT INTO pending SELECT g,d,policy_rev,'pending' FROM policy_state;
 INSERT INTO rule_bucket SELECT (d).id,bucket,debit FROM bucket_facts(d);
 INSERT INTO pending_build SELECT g,held_facts(d),fin_rev,true FROM policy_state;
$$;
'''

MISMATCH = '''SELECT (r.held IS DISTINCT FROM held_facts(r))::int||':'||
 (SELECT count(*) FROM bucket_facts(r) f FULL JOIN (SELECT bucket,debit FROM rule_bucket WHERE rule_id=r.id) q USING(bucket)
  WHERE f.debit IS DISTINCT FROM q.debit) FROM rule_projection r WHERE id=10;'''
SCANS = "SELECT coalesce(sum(coalesce(seq_scan,0)+coalesce(idx_scan,0)),0) FROM pg_stat_xact_user_tables WHERE relname IN ('op','att');"


class Session:
    """One persistent psql backend with bounded waits."""
    def __init__(self, cid, db):
        self.p = subprocess.Popen(['docker', 'exec', '-i', cid, 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1',
                                   '-U', 'postgres', '-d', db], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                  stderr=subprocess.PIPE, text=True, bufsize=1)
        self.q = queue.Queue()
        self.n = 0
        threading.Thread(target=self._read, daemon=True).start()
        self.do("SET statement_timeout='60s'; SET lock_timeout='5s'; SET idle_in_transaction_session_timeout='60s';")

    def _read(self):
        for line in self.p.stdout:
            self.q.put(line.rstrip('\n'))
        self.q.put(None)

    def do(self, sql, timeout=90):
        self.n += 1
        mark = f'__done_{self.n}__'
        self.p.stdin.write(sql + f"\nSELECT '{mark}';\n")
        self.p.stdin.flush()
        out, deadline = [], time.monotonic() + timeout
        while True:
            line = self.q.get(timeout=max(0.1, deadline - time.monotonic()))
            if line is None:
                raise RuntimeError(f'session ended on {sql[:200]!r}: {self.p.stderr.read()[-2000:]}')
            if line == mark:
                return out
            if line:
                out.append(line)

    def close(self):
        try:
            self.p.stdin.close()
            self.p.wait(timeout=10)
        except Exception:
            self.p.kill()


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--image', default='postgres:18.7-trixie')
    ap.add_argument('--rows', type=int, choices=[100_000], default=100_000)
    ap.add_argument('--seconds', type=int, choices=[5], default=5)
    ap.add_argument('--out', type=pathlib.Path, default=pathlib.Path.cwd())
    args = ap.parse_args()
    suffix = uuid.uuid4().hex[:12]
    image = run(['docker', 'image', 'inspect', '--format', '{{.Id}}', args.image]).stdout.strip()
    receipt = {'experiment': 'usg-e2-06-policy-initialization', 'image': image, 'rows': args.rows, 'seconds': args.seconds,
               'parent_sha256': PARENT_SHA, 'specimen_sha256': hashlib.sha256(pathlib.Path(__file__).read_bytes()).hexdigest(),
               'checks': {}}
    out = args.out / f'usg-e2-init-receipt-{suffix}.json'
    cid, sessions = None, []

    def inside(*cmd, data=None, timeout=120, check=True):
        return run(['docker', 'exec', '-i', cid, *cmd], data=data, timeout=timeout, check=check)

    def sql(db, query, *extra):
        return inside('psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', db, *extra, data=query).stdout.strip()

    def check(label, actual, expected):
        receipt['checks'][label] = actual
        print(label, actual, flush=True)
        if actual != expected:
            raise RuntimeError(f'{label}: {actual!r} != {expected!r}')

    def session(db):
        s = Session(cid, db)
        sessions.append(s)
        return s

    def locked(db, expr):
        return sql(db, f'BEGIN; {LOCK} SELECT {expr}; COMMIT;').splitlines()[-1]

    def new_id(db, parity):
        while True:
            i = int(sql(db, "SELECT nextval('new_op');"))
            if i % 2 == parity:
                return i

    def historical(db, count):
        rows = sql(db, "SELECT a.id||','||o.account FROM att a JOIN op o ON o.id=a.op_id WHERE a.state='uncertain' "
                       f"AND a.id%2=1 AND a.id<={args.rows} AND NOT o.open ORDER BY a.id LIMIT {count};")
        return [tuple(map(int, r.split(','))) for r in rows.splitlines()]

    def txn(s, i, acct, action, amount='NULL', end='COMMIT'):
        r = s.do(f"BEGIN; {LOCK} SELECT pg_current_xact_id(); SELECT pending_transition({i},{acct},'{action}',{amount}); {end};")
        return r[0], r[1]

    def schedule(s, db, phase, hist):
        """All transition classes, each its own committed transaction unless stated."""
        xids = []

        def step(label, i, acct, action, amount='NULL', expect='t', end='COMMIT'):
            xid, got = txn(s, i, acct, action, amount, end)
            check(f'{phase}.{label}', got, expect)
            if end == 'COMMIT' and got == 't':
                xids.append(xid)

        m, n = new_id(db, 1), new_id(db, 0)
        for a in ('open', 'reserve', 'authorize', 'unknown', 'close'):
            step(f'matching_{a}', m, 1, a)
        check(f'{phase}.closed_unknown_retained', sql(db, f'SELECT held FROM op_totals({m});'), '40000')
        before = sql(db, "SELECT coalesce((SELECT string_agg(gen||':'||delta,',' ORDER BY gen) FROM pending_held),'');")
        for a in ('open', 'reserve', 'authorize'):
            step(f'nonmatching_{a}', n, 1, a)
        step('nonmatching_settle', n, 1, 'settle', '0.01000001')
        check(f'{phase}.nonmatching_no_delta', sql(db, "SELECT coalesce((SELECT string_agg(gen||':'||delta,',' ORDER BY gen) FROM pending_held),'');"), before)
        (h, acct), (rb, rbacct) = hist
        step('late_historical_settle', h, acct, 'settle', '0.03000001')
        step('duplicate_settle_refused', h, acct, 'settle', '0.03000001', expect='f')
        state = "SELECT (SELECT coalesce(sum(delta),0) FROM pending_held)||':'||(SELECT coalesce(sum(debit),0) FROM pending_delta)||':'||(SELECT fin_rev FROM policy_state)||':'||(SELECT state FROM att WHERE id=%d);" % rb
        before = sql(db, state)
        step('rolled_back_settle', rb, rbacct, 'settle', '0.07000001', end='ROLLBACK')
        check(f'{phase}.rollback_leaves_no_trace', sql(db, state), before)
        # Unoffset matching exposure so the accumulated held delta cannot net to zero.
        step('matching_left_open', new_id(db, 1), 1, 'open')
        return xids

    def activation(s, gen, rev, count_scans):
        """One batch so no transport gap sits inside the locked section. psql \\timing is monotonic."""
        scan = SCANS if count_scans else ''
        t0 = time.monotonic()
        lines = s.do(f"BEGIN ISOLATION LEVEL READ COMMITTED;\n{scan}\n\\timing on\n{LOCK}\nSELECT activate({gen},{rev});\n"
                     f"{scan}\nCOMMIT;\n\\timing off")
        client_ms = (time.monotonic() - t0) * 1000
        times = [float(re.match(r'Time: ([0-9.]+) ms', x).group(1)) for x in lines if x.startswith('Time:')]
        values = [x for x in lines if not x.startswith('Time:')]
        result = values[1] if count_scans else values[0]
        timing = {'lock_wait_ms': times[0], 'lock_held_through_commit_ms': round(sum(times[1:]), 3),
                  'host_batch_round_trip_ms': round(client_ms, 3)}
        scans = int(values[2]) - int(values[0]) if count_scans else None
        return result, timing, scans

    fingerprint = """SELECT md5(
     (SELECT coalesce(string_agg(r::text,'|' ORDER BY id),'') FROM rule_projection r)||
     (SELECT coalesce(string_agg(b::text,'|' ORDER BY rule_id,bucket),'') FROM rule_bucket b WHERE rule_id IN (SELECT id FROM rule_projection))||
     (SELECT policy_rev::text FROM policy_state))||':'||
     (SELECT md5(string_agg(o::text,'|' ORDER BY id)) FROM op o)||':'||(SELECT md5(string_agg(a::text,'|' ORDER BY id)) FROM att a);"""
    definitions = """SELECT md5(string_agg(row(id,scope_kind,scope_key,selector,kind,duration_seconds,anchor)::text,'|' ORDER BY id))
     ||':'||count(*)||':'||(SELECT policy_rev FROM policy_state) FROM rule_projection;"""
    deltas = "SELECT (SELECT delta FROM pending_held WHERE gen=%d)||':'||count(*)||':'||coalesce(sum(debit),0) FROM pending_delta WHERE gen=%d;"

    def compare_windows(db, label):
        late = sql(db, "SELECT sent_at FROM att WHERE id IN (101,303,505,707) AND state='settled' ORDER BY id;").splitlines()
        stamps = ['2026-03-29 10:30:00+00', '2026-03-29 10:30:00.000001+00', '2026-10-25 10:30:00+00', '2026-12-07 00:00:00+00',
                  sql(db, 'SELECT clock_timestamp();')]
        values = [f"('{s}'::timestamptz)" for s in stamps]
        for s in late:
            for shift in ('0', '-1 microsecond', '86400 seconds', '86399.999999 seconds'):
                values.append(f"('{s}'::timestamptz+interval '{shift}')")
        total = sql(db, f"""SELECT count(*)||':'||count(*) FILTER (WHERE p.debit IS DISTINCT FROM rule_debit_facts(r,w.n))
          FROM rule_projection r CROSS JOIN (VALUES {','.join(values)}) w(n) CROSS JOIN LATERAL projected(r.id,w.n) p WHERE r.id=10;""")
        check(label, total, f'{len(values)}:0')

    def full_audit(db, label):
        check(f'{label}.new_rule_held:bucket_mismatches', sql(db, MISMATCH), '0:0')
        check(f'{label}.all_rules:mandatory_mismatches', sql(db, "SELECT audit_policy()||':'||audit_mismatches();"), '0:0')

    try:
        cid = run(['docker', 'run', '--pull=never', '--detach', '--rm', '--name', 'usg-e2-spec-' + suffix,
                   '--label', 'offscreen.specimen=usg-e2-' + suffix, '--network', 'none', '--cpus', '2', '--memory', '768m',
                   '--pids-limit', '128', '--shm-size', '128m', '-e', 'POSTGRES_PASSWORD=' + secrets.token_urlsafe(24), image],
                  timeout=30).stdout.strip()
        assert len(cid) == 64
        for _ in range(60):
            if inside('pg_isready', '-h', '127.0.0.1', '-U', 'postgres', timeout=5, check=False).returncode == 0:
                break
            time.sleep(1)
        else:
            raise RuntimeError('PostgreSQL readiness timeout')
        receipt['version'] = sql('postgres', 'SELECT version();')
        receipt['limits'] = json.loads(run(['docker', 'inspect', '--format',
            '{"network":"{{.HostConfig.NetworkMode}}","nano_cpus":{{.HostConfig.NanoCpus}},"memory":{{.HostConfig.Memory}},"pids":{{.HostConfig.PidsLimit}},"ports":{{json .HostConfig.PortBindings}}}', cid]).stdout)
        sql('postgres', 'CREATE DATABASE base;')
        sql('base', parent.SCHEMA + EXTENSION, '-v', f'n={args.rows}')
        check('base.effective_rules', sql('base', 'SELECT count(*) FROM rule_projection;'), '9')
        check('base.audit', sql('base', "SELECT audit_policy()||':'||audit_mismatches();"), '0:0')
        for db in ('fence', 'delta', 'refuse', 'bound', 'load'):
            sql('postgres', f'CREATE DATABASE {db} TEMPLATE base;')

        # A: quiescent revision-fenced initialization.
        r = session('fence')
        r.do(f'BEGIN ISOLATION LEVEL REPEATABLE READ; SELECT build_fenced(1,{DEF}); COMMIT;')
        check('A.quiescent_publish', locked('fence', 'publish_fenced(1)'), 'ok')
        full_audit('fence', 'A')
        # Fixture reset to the nine-rule policy for B/C.
        sql('fence', f'BEGIN; {LOCK} DELETE FROM rule_projection WHERE id=10; DELETE FROM rule_bucket WHERE rule_id=10; COMMIT;')
        # B and C: three snapshots, each invalidated by a committed matching mutation. No further retry.
        w = session('fence')
        original = sql('fence', definitions)
        refusals = []
        for k, (h, acct) in enumerate(historical('fence', 3), start=1):
            gen = 10 + k
            r.do('BEGIN ISOLATION LEVEL REPEATABLE READ; SELECT fin_rev FROM policy_state;')
            check(f'BC{k}.writer_commit', txn(w, h, acct, 'settle', '0.02000001')[1], 't')
            r.do(f'SELECT build_fenced({gen},{DEF}); COMMIT;')
            refusals.append(locked('fence', f'publish_fenced({gen})'))
            check(f'BC{k}.revision_only_publish', refusals[-1], 'stale_financial_revision')
            check(f'BC{k}.effective_policy_unchanged', sql('fence', definitions), original)
            check(f'BC{k}.staged_is_stale', str(sql('fence', f"""SELECT count(*)>0 FROM bucket_facts({DEF}) f FULL JOIN
              (SELECT bucket,debit FROM rule_bucket WHERE rule_id=10) q USING(bucket) WHERE f.debit IS DISTINCT FROM q.debit;""")), 't')
            check(f'BC{k}.audit', sql('fence', "SELECT audit_policy()||':'||audit_mismatches();"), '0:0')
            sql('fence', f"DELETE FROM rule_bucket WHERE rule_id=10; UPDATE pending SET status='abandoned' WHERE gen={gen};")
        check('C.bounded_refusals', str(len(refusals)), '3')

        # D and E: pending-delta initialization with writers before, during and after the snapshot.
        w, r = session('delta'), session('delta')
        hist = historical('delta', 6)
        sql('delta', f'BEGIN; {LOCK} SELECT register_pending(1,{DEF}); COMMIT;')
        rev = int(sql('delta', 'SELECT expected_policy_rev FROM pending WHERE gen=1;'))
        schedule(w, 'delta', 'pre', hist[0:2])
        snap = r.do('BEGIN ISOLATION LEVEL REPEATABLE READ; SELECT pg_current_snapshot(); SELECT fin_rev FROM policy_state; SELECT pg_backend_pid();')
        snapshot, seen_rev, pid = snap
        xids = schedule(w, 'delta', 'during', hist[2:4])
        overlap = {'snapshot': snapshot, 'reconstruction_backend_state': sql('delta', f'SELECT state FROM pg_stat_activity WHERE pid={pid};'),
                   'fin_rev_seen_by_snapshot': int(seen_rev), 'fin_rev_committed_meanwhile': int(sql('delta', 'SELECT fin_rev FROM policy_state;')),
                   'writer_xids': [int(x) for x in xids]}
        check('D.snapshot_still_open', overlap['reconstruction_backend_state'], 'idle in transaction')
        check('D.snapshot_rereads_old_revision', r.do('SELECT fin_rev FROM policy_state;')[0], seen_rev)
        scans0 = int(r.do(SCANS)[0])
        t0 = time.monotonic()
        r.do('SELECT build(1);')
        build_ms = (time.monotonic() - t0) * 1000
        overlap['reconstruction_op_att_scans'] = int(r.do(SCANS)[0]) - scans0
        r.do('COMMIT;')
        arr = ','.join(f"('{x}'::xid8)" for x in xids)
        overlap['xids_committed_and_invisible_to_snapshot'] = sql('delta',
            f"SELECT count(*) FILTER (WHERE pg_xact_status(x)='committed' AND NOT pg_visible_in_snapshot(x,'{snapshot}'::pg_snapshot))||'/'||count(*) FROM (VALUES {arr}) v(x);")
        check('D.overlapping_commits', overlap['xids_committed_and_invisible_to_snapshot'], f'{len(xids)}/{len(xids)}')
        check('D.scan_counter_positive_control', str(overlap['reconstruction_op_att_scans'] > 0), 'True')
        receipt['overlap'] = overlap
        schedule(w, 'delta', 'post', hist[4:6])
        check('D.pending_not_effective', sql('delta', 'SELECT count(*) FROM rule_projection WHERE id=10;'), '0')
        # Discrimination control: the staged baseline alone must differ from current facts.
        check('D.baseline_alone_is_stale', sql('delta', f"""SELECT (count(*)>0)::text FROM bucket_facts({DEF}) f FULL JOIN
          (SELECT bucket,debit FROM rule_bucket WHERE rule_id=10) q USING(bucket) WHERE f.debit IS DISTINCT FROM q.debit;"""), 'true')
        check('D.held_delta_nonzero', sql('delta', 'SELECT delta FROM pending_held WHERE gen=1;'), '300000')
        check('D.base_held_alone_is_stale', sql('delta', f'SELECT (base_held IS DISTINCT FROM held_facts({DEF}))::text FROM pending_build WHERE gen=1;'), 'true')
        receipt['D'] = {'build_ms_host_monotonic': round(build_ms, 3), 'held:delta_buckets:delta_debit': sql('delta', deltas % (1, 1))}
        result, timing, scans = activation(session('delta'), 1, rev, True)
        check('D.activate', result, 'ok')
        check('D.activation_op_att_scans', str(scans), '0')
        receipt['D']['activation'] = timing
        full_audit('delta', 'D')
        compare_windows('delta', 'D.window_cases:oracle_mismatches')

        # F: refusals preserve effective policy and facts.
        w, r = session('refuse'), session('refuse')
        hist = historical('refuse', 2)
        sql('refuse', f'BEGIN; {LOCK} SELECT register_pending(1,{DEF}); COMMIT;')
        rev = int(sql('refuse', 'SELECT expected_policy_rev FROM pending WHERE gen=1;'))
        schedule(w, 'refuse', 'F', hist)

        def refused(label, expr, expected):
            before = sql('refuse', fingerprint), sql('refuse', deltas % (1, 1))
            check(f'F.{label}', locked('refuse', expr), expected)
            check(f'F.{label}.unchanged', str((sql('refuse', fingerprint), sql('refuse', deltas % (1, 1))) == before), 'True')

        refused('no_build', f'activate(1,{rev})', 'incomplete_build')
        r.do('BEGIN ISOLATION LEVEL REPEATABLE READ; SELECT build(1,false); COMMIT;')
        refused('incomplete_build', f'activate(1,{rev})', 'incomplete_build')
        sql('refuse', 'UPDATE pending_build SET complete=true WHERE gen=1;')  # fixture completes the same staged build
        refused('wrong_generation', f'activate(99,{rev})', 'wrong_generation')
        sql('refuse', f'BEGIN; {LOCK} UPDATE policy_state SET policy_rev=policy_rev+1; COMMIT;')
        refused('stale_policy_revision', f'activate(1,{rev})', 'stale_policy_revision')
        sql('refuse', f'BEGIN; {LOCK} UPDATE policy_state SET policy_rev=policy_rev-1; COMMIT;')  # fixture reset
        before = sql('refuse', fingerprint), sql('refuse', deltas % (1, 1))
        aborted = sql('refuse', f"BEGIN; {LOCK} SELECT activate(1,{rev}); SELECT count(*) FROM rule_projection WHERE id=10; ROLLBACK;").split()
        check('F.aborted_activation_applied_inside', ':'.join(aborted), 'ok:1')
        check('F.aborted_activation.unchanged', str((sql('refuse', fingerprint), sql('refuse', deltas % (1, 1))) == before), 'True')
        check('F.valid_activation_after_refusals', locked('refuse', f'activate(1,{rev})'), 'ok')
        full_audit('refuse', 'F')
        refused('repeat_activation', f'activate(1,{rev})', 'wrong_generation')
        full_audit('refuse', 'F.after_repeat')

        # F: delta-key bound, isolated negative-control generation in its own database.
        r = session('bound')
        sql('bound', f'BEGIN; {LOCK} SELECT register_pending(2,{DEF}); COMMIT;')
        rev = int(sql('bound', 'SELECT expected_policy_rev FROM pending WHERE gen=2;'))
        r.do('BEGIN ISOLATION LEVEL REPEATABLE READ; SELECT build(2); COMMIT;')
        sql('bound', "INSERT INTO pending_delta SELECT 2,'2030-01-01 00:00:00+00'::timestamptz+i*interval '1 hour',1 FROM generate_series(1,1025) i;")
        check('F.injected_delta_keys', sql('bound', 'SELECT count(*) FROM pending_delta WHERE gen=2;'), '1025')
        before = sql('bound', fingerprint), sql('bound', deltas % (2, 2))
        check('F.delta_bound', locked('bound', f'activate(2,{rev})'), 'delta_bound')
        check('F.delta_bound.unchanged', str((sql('bound', fingerprint), sql('bound', deltas % (2, 2))) == before), 'True')

        # Small concurrent writer sample around one pending initialization.
        r = session('load')
        sql('load', f'BEGIN; {LOCK} SELECT register_pending(1,{DEF}); COMMIT;')
        rev = int(sql('load', 'SELECT expected_policy_rev FROM pending WHERE gen=1;'))
        a = session('load')
        script = ('\\set account random(1,1000)\n\\set k random(0,494)\n\\set hid 101*(2*:k+1)\n\\set hacct 1+:hid%1000\n'
                  "SELECT nextval('new_op') AS id \\gset\n")
        steps = [(':id', ':account', 'open', ''), (':id', ':account', 'reserve', ''), (':id', ':account', 'authorize', ''),
                 (':id', ':account', 'unknown', ''), (':id', ':account', 'close', ''), (':id', ':account', 'settle', ',0.02500001'),
                 (':id', ':account', 'settle', ',0.02500001'), (':hid', ':hacct', 'settle', ',0.01500001')]
        for i, acct, action, amount in steps:
            script += f"BEGIN;\nSET LOCAL lock_timeout='1s';\n{LOCK}\nSELECT writer_step({i},{acct},'{action}'{amount});\nCOMMIT;\n"
        inside('sh', '-c', 'cat > /tmp/writers.pgbench', data=script)
        writers = subprocess.Popen(['docker', 'exec', cid, 'pgbench', '-n', '-M', 'prepared', '-U', 'postgres', '-d', 'load',
                                    '-f', '/tmp/writers.pgbench', '-c', '8', '-j', '4', '-T', str(args.seconds), '--max-tries=1', '-r'],
                                   stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        started = time.monotonic()
        rev_now = lambda: int(a.do('SELECT fin_rev FROM policy_state;')[0])
        while rev_now() < 20:
            if time.monotonic() - started > 15 or writers.poll() is not None:
                raise RuntimeError('writers did not progress')
        load = {'fin_rev_before_snapshot': rev_now()}
        size = "SELECT pg_total_relation_size('rule_bucket');"
        load['rule_bucket_bytes_before_build'] = int(a.do(size)[0])
        t0 = time.monotonic()
        r.do('BEGIN ISOLATION LEVEL REPEATABLE READ; SELECT build(1); COMMIT;')
        load['build_ms_host_monotonic'] = round((time.monotonic() - t0) * 1000, 3)
        load['fin_rev_after_build'] = rev_now()
        load['writers_running_after_build'] = writers.poll() is None
        load['delta_buckets_before_activation'] = int(a.do('SELECT count(*) FROM pending_delta WHERE gen=1;')[0])
        load['held_delta_just_before_activation'] = a.do('SELECT delta FROM pending_held WHERE gen=1;')[0]
        result, timing, _ = activation(a, 1, rev, False)
        load['activation'] = dict(timing, result=result)
        load['writers_running_after_activation'] = writers.poll() is None
        load['fin_rev_after_activation'] = rev_now()
        stdout, stderr = writers.communicate(timeout=60)
        load['pgbench'] = {'returncode': writers.returncode, 'stdout': stdout, 'stderr': stderr}
        load['fin_rev_final_successful_transitions'] = rev_now()
        load['writer_refusals'] = int(sql('load', 'SELECT CASE WHEN is_called THEN last_value ELSE 0 END FROM writer_refused;'))
        load['held_delta_applied'] = sql('load', 'SELECT delta FROM pending_held WHERE gen=1;')
        load['accumulated_delta_buckets'] = int(sql('load', 'SELECT count(*) FROM pending_delta WHERE gen=1;'))
        load['rule_bucket_bytes_after'] = int(sql('load', size))
        load['storage'] = json.loads(sql('load', """SELECT json_build_object(
          'new_rule_bucket_rows',(SELECT count(*) FROM rule_bucket WHERE rule_id=10),
          'new_rule_bucket_tuple_bytes',(SELECT sum(pg_column_size(b.*)) FROM rule_bucket b WHERE rule_id=10),
          'pending_tables_total_bytes',pg_total_relation_size('pending')+pg_total_relation_size('pending_held')
             +pg_total_relation_size('pending_delta')+pg_total_relation_size('pending_build'),
          'pending_delta_total_bytes',pg_total_relation_size('pending_delta'));"""))
        receipt['load'] = load
        print(json.dumps(load, indent=1), flush=True)
        check('load.activate', result, 'ok')
        check('load.pgbench_exit', str(writers.returncode), '0')
        check('load.writers_committed_during_build', str(load['fin_rev_after_build'] > load['fin_rev_before_snapshot']), 'True')
        full_audit('load', 'load')
        compare_windows('load', 'load.window_cases:oracle_mismatches')
        receipt['completed'] = True
    except BaseException as e:
        receipt['completed'] = False
        receipt['error'] = repr(e)
        raise
    finally:
        for s in sessions:
            s.close()
        if cid is not None and len(cid) == 64:
            cleaned = run(['docker', 'rm', '-f', '-v', cid], timeout=30, check=False)
            receipt['cleanup'] = {'returncode': cleaned.returncode, 'stderr': cleaned.stderr}
        out.write_text(json.dumps(receipt, indent=1) + '\n', encoding='utf-8')
        print('Receipt:', out, flush=True)


if __name__ == '__main__':
    main()
