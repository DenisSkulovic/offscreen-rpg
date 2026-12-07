#!/usr/bin/env python3
"""USG-D01 E2 policy-window aggregate discriminator. No repo edits, provider calls or ports.
Requires a locally available postgres:18.7-trixie image (or explicit --image).
Synthetic SQL, not the Usage package, migration or qualification suite.
"""
import argparse
import hashlib
import json
import pathlib
import secrets
import subprocess
import time
import uuid

BASE = 'cda56334d0983d5d7280abbdb1f6c73535cf3149'
SCHEMA = r'''
CREATE TABLE op(id bigint PRIMARY KEY, account int NOT NULL, cap bigint NOT NULL, open bool NOT NULL);
CREATE TABLE att(id bigint PRIMARY KEY, op_id bigint NOT NULL REFERENCES op(id), state text NOT NULL,
  bound bigint NOT NULL, actual numeric, sent_at timestamptz NOT NULL);
INSERT INTO op SELECT i, 1 + i % 1000, 100000, (i % 997 = 0) FROM generate_series(1, :n) i;
INSERT INTO att SELECT i, i, CASE WHEN i % 101 = 0 THEN 'uncertain' WHEN i % 31 = 0 THEN 'reserved' ELSE 'settled' END,
  40000, CASE WHEN i % 101 <> 0 AND i % 31 <> 0 THEN 0.02500001 END,
  timestamp with time zone '2026-12-07 00:00:00+00' - (i % 43200) * interval '1 minute' FROM generate_series(1, :n) i;
-- Closed reserved attempts are not a valid E1 state; keep historical unknowns, not reservations.
UPDATE att a SET state='released' FROM op o WHERE a.op_id=o.id AND NOT o.open AND a.state='reserved';
-- Multiple settled attempts per some tasks, with both ordinary and overrun history.
INSERT INTO att SELECT :n + i, i, 'settled', 40000, CASE WHEN i % 47=0 THEN 0.12500001 ELSE 0.00900001 END,
  timestamp with time zone '2026-12-07 00:00:00+00' - (i % 43200) * interval '1 minute'
FROM generate_series(1, :n) i WHERE i % 7 = 0;
CREATE INDEX op_account ON op(account);
CREATE INDEX att_op ON att(op_id);
CREATE INDEX att_settled ON att(sent_at, op_id) WHERE state='settled';
CREATE INDEX att_pending ON att(op_id) WHERE state IN ('reserved','dispatch_committed','uncertain');
CREATE INDEX op_open ON op(id) WHERE open;
ANALYZE;
CREATE FUNCTION original(p_account int, p_since timestamptz) RETURNS TABLE(debit numeric, held numeric) LANGUAGE sql STABLE AS $$
 SELECT
 (SELECT coalesce(sum(ceil(a.actual*1000000)),0) FROM att a JOIN op o ON o.id=a.op_id
  WHERE a.state='settled' AND (p_account IS NULL OR o.account=p_account) AND a.sent_at>=p_since),
 (SELECT coalesce(sum(t.p+CASE WHEN t.open THEN greatest(0,t.cap-t.a-t.p) ELSE 0 END),0) FROM
  (SELECT o.cap,o.open,coalesce(sum(ceil(a.actual*1000000)) FILTER(WHERE a.state='settled'),0) a,
  coalesce(sum(a.bound) FILTER(WHERE a.state IN ('reserved','dispatch_committed','uncertain')),0) p
  FROM op o LEFT JOIN att a ON o.id=a.op_id WHERE p_account IS NULL OR o.account=p_account GROUP BY o.id) t)
$$;
CREATE FUNCTION split(p_account int, p_since timestamptz) RETURNS TABLE(debit numeric, held numeric) LANGUAGE sql STABLE AS $$
 SELECT
 (SELECT coalesce(sum(ceil(a.actual*1000000)),0) FROM att a JOIN op o ON o.id=a.op_id
  WHERE a.state='settled' AND (p_account IS NULL OR o.account=p_account) AND a.sent_at>=p_since),
 (SELECT coalesce(sum(t.p+greatest(0,t.cap-t.a-t.p)),0) FROM
  (SELECT o.cap,coalesce(sum(ceil(a.actual*1000000)) FILTER(WHERE a.state='settled'),0) a,
  coalesce(sum(a.bound) FILTER(WHERE a.state IN ('reserved','dispatch_committed','uncertain')),0) p
  FROM op o LEFT JOIN att a ON o.id=a.op_id WHERE o.open AND (p_account IS NULL OR o.account=p_account) GROUP BY o.id) t)
 + (SELECT coalesce(sum(a.bound),0) FROM att a JOIN op o ON o.id=a.op_id WHERE NOT o.open
    AND a.state IN ('reserved','dispatch_committed','uncertain') AND (p_account IS NULL OR o.account=p_account))
$$;
CREATE TABLE reservations(account int PRIMARY KEY, amount int NOT NULL CHECK(amount>0));
-- Exact boundary fixtures, including Vilnius spring/fall DST and fractional rolling edges.
INSERT INTO op(id,account,cap,open) SELECT 2200000+i,1,100000,false FROM generate_series(1,15) i;
INSERT INTO att(id,op_id,state,bound,actual,sent_at)
SELECT 2200000+i,2200000+i,'settled',40000,0.00000101,stamp::timestamptz
FROM (VALUES
 (1,'2026-03-28 21:59:59.999999+00'),(2,'2026-03-28 22:00:00+00'),
 (3,'2026-03-29 20:59:59.999999+00'),(4,'2026-03-29 21:00:00+00'),
 (5,'2026-10-24 20:59:59.999999+00'),(6,'2026-10-24 21:00:00+00'),
 (7,'2026-10-25 21:59:59.999999+00'),(8,'2026-10-25 22:00:00+00'),
 (9,'2026-03-29 08:30:00+00'),(10,'2026-03-29 08:30:00.000001+00'),
 (11,'2026-03-29 09:15:00+00'),(12,'2026-03-29 10:30:00+00'),
 (13,'2026-03-29 10:30:00.000001+00'),(14,'2026-03-29 10:45:00+00'),
 (15,'2026-03-29 10:15:00+00')) x(i,stamp);

-- Mandatory-rule discriminator only: platform/account lifetime and platform Vilnius day.
CREATE TABLE totals(scope_account int PRIMARY KEY, debit numeric NOT NULL CHECK(debit>=0), held numeric NOT NULL CHECK(held>=0));
CREATE TABLE days(day date PRIMARY KEY, debit numeric NOT NULL CHECK(debit>=0));
CREATE SEQUENCE new_op START WITH 3000001;
CREATE VIEW fact_totals AS
WITH per_op AS (
 SELECT o.id,o.account,o.cap,o.open,coalesce(sum(ceil(a.actual*1000000)) FILTER(WHERE a.state='settled'),0) AS a,
 coalesce(sum(a.bound) FILTER(WHERE a.state IN ('reserved','dispatch_committed','uncertain')),0) AS p
 FROM op o LEFT JOIN att a ON o.id=a.op_id GROUP BY o.id
), per_account AS (
 SELECT account AS scope_account,sum(a) AS debit,sum(p+CASE WHEN open THEN greatest(0,cap-a-p) ELSE 0 END) AS held FROM per_op GROUP BY account
) SELECT * FROM per_account UNION ALL SELECT 0,sum(debit),sum(held) FROM per_account;
CREATE VIEW fact_days AS SELECT (sent_at AT TIME ZONE 'Europe/Vilnius')::date AS day, sum(ceil(actual*1000000)) AS debit FROM att WHERE state='settled' GROUP BY 1;
INSERT INTO totals SELECT * FROM fact_totals;
INSERT INTO days SELECT * FROM fact_days;
CREATE FUNCTION op_totals(p_id bigint) RETURNS TABLE(debit numeric,held numeric) LANGUAGE sql STABLE AS $$
 SELECT a,p+CASE WHEN open THEN greatest(0,cap-a-p) ELSE 0 END FROM (
 SELECT o.cap,o.open,coalesce(sum(ceil(t.actual*1000000)) FILTER(WHERE t.state='settled'),0) AS a,
 coalesce(sum(t.bound) FILTER(WHERE t.state IN ('reserved','dispatch_committed','uncertain')),0) AS p
 FROM op o LEFT JOIN att t ON t.op_id=o.id WHERE o.id=p_id GROUP BY o.id) q
$$;
-- Caller holds the same global xact lock used by both comparison paths.
-- One possible send per new task, fixed synthetic cap, not production admission.
CREATE FUNCTION transition(p_id bigint,p_account int,p_action text,p_amount numeric DEFAULT NULL,p_ceiling numeric DEFAULT 1e30)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE old_a numeric:=0; old_h numeric:=0; new_a numeric; new_h numeric; stamp timestamptz; n int; matched boolean; capval constant bigint:=100000;
BEGIN
 IF p_action='open' THEN
   IF EXISTS(SELECT 1 FROM op WHERE id=p_id) THEN RETURN false; END IF;
   IF (SELECT count(*) FROM totals WHERE scope_account IN (0,p_account))<>2 THEN RAISE EXCEPTION 'missing totals'; END IF;
   IF EXISTS(SELECT 1 FROM totals WHERE scope_account IN (0,p_account) AND debit+held+capval>p_ceiling) OR
      (SELECT held FROM totals WHERE scope_account=0)+coalesce((SELECT debit FROM days WHERE day=(clock_timestamp() AT TIME ZONE 'Europe/Vilnius')::date),0)+capval>p_ceiling THEN RETURN false; END IF;
   INSERT INTO op VALUES(p_id,p_account,capval,true);
 ELSE
   SELECT true INTO matched FROM op WHERE id=p_id AND account=p_account;
   IF matched IS DISTINCT FROM true THEN RETURN false; END IF;
   SELECT debit,held INTO STRICT old_a,old_h FROM op_totals(p_id);
   IF p_action='reserve' THEN
     INSERT INTO att SELECT p_id,p_id,'reserved',40000,NULL,clock_timestamp() FROM op WHERE id=p_id AND open ON CONFLICT DO NOTHING;
     GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RETURN false; END IF;
   ELSIF p_action='authorize' THEN
     UPDATE att SET state='dispatch_committed',sent_at=clock_timestamp() WHERE id=p_id AND state='reserved' AND EXISTS(SELECT 1 FROM op WHERE id=p_id AND open);
     GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RETURN false; END IF;
   ELSIF p_action='unknown' THEN
     UPDATE att SET state='uncertain' WHERE id=p_id AND state='dispatch_committed';
     GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RETURN false; END IF;
   ELSIF p_action='settle' THEN
     IF p_amount IS NULL OR p_amount<0 THEN RAISE EXCEPTION 'invalid amount'; END IF;
     UPDATE att SET state='settled',actual=p_amount WHERE id=p_id AND state IN ('dispatch_committed','uncertain') RETURNING sent_at INTO stamp;
     IF NOT FOUND THEN RETURN false; END IF;
     INSERT INTO days VALUES((stamp AT TIME ZONE 'Europe/Vilnius')::date,ceil(p_amount*1000000)) ON CONFLICT(day) DO UPDATE SET debit=days.debit+excluded.debit;
   ELSIF p_action='close' THEN
     UPDATE op SET open=false WHERE id=p_id AND open;
     GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RETURN false; END IF;
     UPDATE att SET state='released' WHERE op_id=p_id AND state='reserved';
   ELSE RAISE EXCEPTION 'bad action'; END IF;
 END IF;
 SELECT debit,held INTO STRICT new_a,new_h FROM op_totals(p_id);
 UPDATE totals SET debit=debit+new_a-old_a,held=held+new_h-old_h WHERE scope_account IN (0,p_account);
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>2 THEN RAISE EXCEPTION 'missing totals'; END IF;
 RETURN true;
END $$;
CREATE FUNCTION checked_transition(p_id bigint,p_account int,p_action text,p_amount numeric DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT transition(p_id,p_account,p_action,p_amount) THEN RAISE EXCEPTION 'unexpected refusal: %',p_action; END IF; END $$;
CREATE FUNCTION audit_mismatches() RETURNS bigint LANGUAGE sql STABLE AS $$
 SELECT (SELECT count(*) FROM fact_totals f FULL JOIN totals t USING(scope_account) WHERE f.debit IS DISTINCT FROM t.debit OR f.held IS DISTINCT FROM t.held)
 + (SELECT count(*) FROM fact_days f FULL JOIN days d USING(day) WHERE f.debit IS DISTINCT FROM d.debit)
$$;
-- Synthetic dimensions stand in for the five immutable selector fields and story identity.
CREATE TABLE rule_projection (
 id int PRIMARY KEY, scope_kind text NOT NULL, scope_key int NOT NULL,
 selector jsonb NOT NULL, kind text NOT NULL, duration_seconds int, anchor timestamptz,
 held numeric CHECK(held>=0)
);
CREATE TABLE rule_bucket (
 rule_id int REFERENCES rule_projection(id), bucket timestamptz NOT NULL,
 debit numeric NOT NULL CHECK(debit>=0), PRIMARY KEY(rule_id,bucket)
);
CREATE FUNCTION rule_match(r rule_projection, acct int, oid bigint) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
 SELECT (CASE (r).scope_kind WHEN 'platform' THEN true WHEN 'account' THEN acct=(r).scope_key
          WHEN 'story' THEN 1+(acct-1)%100=(r).scope_key ELSE false END)
 AND jsonb_build_object('capability',CASE WHEN oid%2=1 THEN 'text' ELSE 'image' END,
  'routeId','route-'||(oid%3),'providerId','provider-'||(acct%2),
  'modelId','model-'||(oid%5),'purpose',CASE WHEN acct%2=1 THEN 'story' ELSE 'support' END) @> (r).selector
$$;
CREATE FUNCTION hour_bin(t timestamptz) RETURNS timestamptz LANGUAGE sql IMMUTABLE AS $$
 SELECT date_bin(interval '1 hour',t,'2000-01-01 00:00:00+00'::timestamptz)
$$;
CREATE FUNCTION bucket_of(r rule_projection,t timestamptz) RETURNS timestamptz LANGUAGE sql STABLE AS $$
 SELECT CASE (r).kind WHEN 'lifetime' THEN '-infinity'::timestamptz
 WHEN 'local_day' THEN date_trunc('day',t AT TIME ZONE 'Europe/Vilnius') AT TIME ZONE 'Europe/Vilnius'
 WHEN 'anchored_duration' THEN date_bin(make_interval(secs=>(r).duration_seconds::double precision),t,(r).anchor)
 WHEN 'rolling' THEN hour_bin(t) END
$$;
CREATE FUNCTION held_facts(r rule_projection) RETURNS numeric LANGUAGE sql STABLE AS $$
 SELECT (SELECT coalesce(sum(t.p+greatest(0,t.cap-t.a-t.p)),0) FROM
  (SELECT o.cap,coalesce(sum(ceil(a.actual*1000000)) FILTER(WHERE a.state='settled'),0) a,
  coalesce(sum(a.bound) FILTER(WHERE a.state IN ('reserved','dispatch_committed','uncertain')),0) p
  FROM op o LEFT JOIN att a ON o.id=a.op_id WHERE o.open AND rule_match(r,o.account,o.id) GROUP BY o.id) t)
 + (SELECT coalesce(sum(a.bound),0) FROM att a JOIN op o ON o.id=a.op_id WHERE NOT o.open
 AND a.state IN ('reserved','dispatch_committed','uncertain') AND rule_match(r,o.account,o.id))
$$;
CREATE FUNCTION bucket_facts(r rule_projection) RETURNS TABLE(bucket timestamptz,debit numeric) LANGUAGE sql STABLE AS $$
 SELECT bucket_of(r,a.sent_at),sum(ceil(a.actual*1000000)) FROM att a JOIN op o ON o.id=a.op_id
 WHERE a.state='settled' AND rule_match(r,o.account,o.id) GROUP BY 1
$$;
-- This is deliberately a quiescent single-transaction initialization, not a live backfill protocol.
CREATE FUNCTION initialize_rule(p_id int) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r rule_projection%ROWTYPE;
BEGIN
 SELECT * INTO STRICT r FROM rule_projection WHERE id=p_id;
 IF r.held IS NOT NULL THEN RAISE EXCEPTION 'already initialized'; END IF;
 INSERT INTO rule_bucket SELECT p_id,bucket,debit FROM bucket_facts(r);
 UPDATE rule_projection SET held=held_facts(r) WHERE id=p_id;
END $$;
CREATE FUNCTION rule_debit_facts(r rule_projection,n timestamptz) RETURNS numeric LANGUAGE sql STABLE AS $$
 SELECT coalesce(sum(ceil(a.actual*1000000)),0) FROM att a JOIN op o ON o.id=a.op_id
 WHERE a.state='settled' AND rule_match(r,o.account,o.id) AND
 CASE (r).kind WHEN 'lifetime' THEN true
 WHEN 'local_day' THEN a.sent_at >= (date_trunc('day',n AT TIME ZONE 'Europe/Vilnius') AT TIME ZONE 'Europe/Vilnius')
   AND a.sent_at < ((date_trunc('day',n AT TIME ZONE 'Europe/Vilnius')+interval '1 day') AT TIME ZONE 'Europe/Vilnius')
 WHEN 'anchored_duration' THEN
   floor((extract(epoch FROM a.sent_at)-extract(epoch FROM (r).anchor))/(r).duration_seconds)=
   floor((extract(epoch FROM n)-extract(epoch FROM (r).anchor))/(r).duration_seconds)
 WHEN 'rolling' THEN a.sent_at>n-make_interval(secs=>(r).duration_seconds::double precision) AND a.sent_at<=n ELSE false END
$$;
CREATE FUNCTION projected(p_id int,n timestamptz) RETURNS TABLE(debit numeric,held numeric) LANGUAGE plpgsql STABLE AS $$
DECLARE r rule_projection%ROWTYPE; lo timestamptz; lb timestamptz; ub timestamptz; b numeric; e numeric;
BEGIN
 SELECT * INTO STRICT r FROM rule_projection WHERE id=p_id;
 IF r.held IS NULL THEN RAISE EXCEPTION 'uninitialized projection'; END IF;
 IF r.kind <> 'rolling' THEN
  SELECT coalesce((SELECT q.debit FROM rule_bucket q WHERE q.rule_id=p_id AND q.bucket=bucket_of(r,n)),0) INTO b;
 ELSE
  lo:=n-make_interval(secs=>r.duration_seconds::double precision); lb:=hour_bin(lo); ub:=hour_bin(n);
  SELECT coalesce(sum(q.debit),0) INTO b FROM rule_bucket q WHERE q.rule_id=p_id AND q.bucket>lb AND q.bucket<ub;
  -- Two nonoverlapping exact raw edge ranges; also correct when both endpoints are in one hour.
  SELECT coalesce(sum(v),0) INTO e FROM (
   SELECT ceil(a.actual*1000000) v FROM att a JOIN op o ON o.id=a.op_id WHERE a.state='settled'
    AND a.sent_at>lo AND a.sent_at<=n AND a.sent_at<lb+interval '1 hour' AND rule_match(r,o.account,o.id)
   UNION ALL
   SELECT ceil(a.actual*1000000) v FROM att a JOIN op o ON o.id=a.op_id WHERE a.state='settled'
    AND a.sent_at>lo AND a.sent_at<=n AND a.sent_at>=ub AND a.sent_at>=lb+interval '1 hour' AND rule_match(r,o.account,o.id)
  ) q;
  b:=b+e;
 END IF;
 RETURN QUERY SELECT b,r.held;
END $$;
-- Same transaction as the previous synthetic authoritative transition. This wraps that specimen,
-- not product code. Its existing mandatory totals are intentionally retained in this experiment.
CREATE FUNCTION policy_transition(p_id bigint,acct int,action text,amount numeric DEFAULT NULL) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE before_h numeric; after_h numeric; stamp timestamptz; r rule_projection%ROWTYPE;
BEGIN
 SELECT coalesce((SELECT held FROM op_totals(p_id)),0) INTO before_h;
 IF NOT transition(p_id,acct,action,amount) THEN RETURN false; END IF;
 SELECT held INTO STRICT after_h FROM op_totals(p_id);
 FOR r IN SELECT * FROM rule_projection WHERE rule_match(rule_projection,acct,p_id) ORDER BY id LOOP
  IF r.held IS NULL THEN RAISE EXCEPTION 'missing ready projection'; END IF;
  UPDATE rule_projection SET held=held+after_h-before_h WHERE id=r.id;
  IF action='settle' THEN
   SELECT sent_at INTO STRICT stamp FROM att WHERE id=p_id;
   INSERT INTO rule_bucket VALUES(r.id,bucket_of(r,stamp),ceil(amount*1000000))
   ON CONFLICT(rule_id,bucket) DO UPDATE SET debit=rule_bucket.debit+excluded.debit;
  END IF;
 END LOOP;
 RETURN true;
END $$;
CREATE FUNCTION checked_policy_transition(p_id bigint,acct int,action text,amount numeric DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF NOT policy_transition(p_id,acct,action,amount) THEN RAISE EXCEPTION 'unexpected refusal: %',action; END IF; END $$;
CREATE FUNCTION audit_policy() RETURNS bigint LANGUAGE plpgsql STABLE AS $$
DECLARE r rule_projection%ROWTYPE; mismatches bigint:=0; m bigint;
BEGIN
 FOR r IN SELECT * FROM rule_projection ORDER BY id LOOP
  IF r.held IS DISTINCT FROM held_facts(r) THEN mismatches:=mismatches+1; END IF;
  SELECT count(*) INTO m FROM bucket_facts(r) f FULL JOIN
   (SELECT bucket,debit FROM rule_bucket WHERE rule_id=r.id) q USING(bucket)
   WHERE f.debit IS DISTINCT FROM q.debit;
  mismatches:=mismatches+m;
 END LOOP;
 RETURN mismatches;
END $$;
INSERT INTO rule_projection VALUES
(1,'platform',0,'{}','lifetime',NULL,NULL,NULL),
(2,'platform',0,'{}','local_day',NULL,NULL,NULL),
(3,'account',1,'{}','lifetime',NULL,NULL,NULL),
(4,'story',1,'{"purpose":"story"}','local_day',NULL,NULL,NULL),
(5,'platform',0,'{"purpose":"story"}','anchored_duration',5400,'2026-03-29 00:15:00+00',NULL),
(6,'platform',0,'{"purpose":"story"}','rolling',7200,NULL,NULL),
(7,'story',1,'{"capability":"text","routeId":"route-2","providerId":"provider-1","modelId":"model-1","purpose":"story"}','lifetime',NULL,NULL,NULL),
(8,'account',1,'{"providerId":"provider-1"}','rolling',900,NULL,NULL);
SELECT initialize_rule(id) FROM rule_projection ORDER BY id;

'''


def run(cmd, *, data=None, timeout=120, check=True):
    p = subprocess.run(cmd, input=data, text=True, capture_output=True, timeout=timeout)
    if check and p.returncode:
        raise RuntimeError(f'{cmd[:4]} exit={p.returncode}: {p.stderr[-3000:]}')
    return p


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--image', default='postgres:18.7-trixie')
    ap.add_argument('--rows', type=int, choices=[100_000, 1_000_000], default=100_000)
    ap.add_argument('--seconds', type=int, choices=[3, 5, 10], default=5)
    ap.add_argument('--out', type=pathlib.Path, default=pathlib.Path.cwd())
    args = ap.parse_args()
    suffix = uuid.uuid4().hex[:12]
    name = 'usg-e2-spec-' + suffix
    # Resolve exact local image without pulling any artifact. No published ports/network.
    image = run(['docker', 'image', 'inspect', '--format', '{{.Id}}', args.image]).stdout.strip()
    if not image.startswith('sha256:'):
        raise RuntimeError('Expected a local immutable Docker image ID')
    receipt = {'baseline': BASE, 'image': image, 'rows': args.rows, 'seconds': args.seconds,
               'scope': 'synthetic policy projection/window and maintenance discriminator; not all-rule admission or Usage qualification', 'results': [],
               'specimen_sha256': hashlib.sha256(pathlib.Path(__file__).read_bytes()).hexdigest()}
    cid = None
    args.out.mkdir(parents=True, exist_ok=True)
    out = args.out / ('usg-e2-policy-receipt-' + suffix + '.json')

    def inside(*cmd, data=None, timeout=120, check=True):
        if cid is None:
            raise RuntimeError('No owned container')
        return run(['docker', 'exec', '-i', cid, *cmd], data=data, timeout=timeout, check=check)

    def sql(query, *extra):
        return inside('psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres', *extra, data=query).stdout.strip()

    def bench(label, script, clients, *, duration=None, transactions=None):
        inside('sh', '-c', 'cat > /tmp/usg-e2.pgbench', data=script)
        opts = ['-T', str(duration)] if duration else ['-t', str(transactions)]
        p = inside('pgbench', '-n', '-M', 'prepared', '-U', 'postgres', '-d', 'postgres',
                   '-f', '/tmp/usg-e2.pgbench', '-c', str(clients), '-j', str(min(4, clients)),
                   '--max-tries=1', '-r', *opts, timeout=duration + 60 if duration else 60, check=False)
        item = {'case': label, 'clients': clients, 'returncode': p.returncode, 'stdout': p.stdout, 'stderr': p.stderr}
        receipt['results'].append(item)
        print(label, clients, 'exit', p.returncode, flush=True)
        print(p.stdout, p.stderr, flush=True)
        return p

    try:
        cid = run(['docker','run','--pull=never','--detach','--rm','--name',name,
                   '--label','offscreen.specimen=usg-e2-'+suffix,'--network','none','--cpus','2',
                   '--memory','768m','--pids-limit','128','--shm-size','128m',
                   '-e','POSTGRES_PASSWORD='+secrets.token_urlsafe(24),image], timeout=30).stdout.strip()
        if len(cid) != 64:
            raise RuntimeError('Unexpected container ID')
        for _ in range(60):
            if inside('pg_isready','-U','postgres',timeout=5,check=False).returncode == 0:
                # Official image initializes via a temporary socket-only server; wait for TCP readiness too.
                if inside('pg_isready','-h','127.0.0.1','-U','postgres',timeout=5,check=False).returncode == 0:
                    break
            time.sleep(1)
        else:
            raise RuntimeError('PostgreSQL readiness timeout')
        receipt['version'] = sql('SELECT version();')
        sql(SCHEMA, '-v', 'n='+str(args.rows))
        def audit(label):
            value = sql('SELECT audit_policy()||\':\'||audit_mismatches();')
            receipt[label] = value
            if value != '0:0': raise RuntimeError(label+' mismatch: '+value)
        audit('initial_full_audit')
        def assert_debit(rule,stamp,expected):
            result=sql(f"SELECT debit FROM projected({rule},'{stamp}'::timestamptz);")
            if result!=str(expected): raise RuntimeError(f'boundary rule {rule} at {stamp}: {result} != {expected}')
            receipt['boundaries'].append({'rule':rule,'now':stamp,'debit':result})
        receipt['boundaries']=[]
        assert_debit(2,'2026-03-29 10:30:00+00',18)
        assert_debit(2,'2026-10-25 10:30:00+00',4)
        assert_debit(5,'2026-03-29 10:30:00+00',8)
        assert_debit(6,'2026-03-29 10:30:00+00',8)
        assert_debit(8,'2026-03-29 10:30:00+00',2)
        assert sql("SELECT rule_match(r,1,2200001)::text||':'||rule_match(r,2,2200001)::text||':'||rule_match(r,1,2200002)::text FROM rule_projection r WHERE id=7;")=='true:false:false'
        # Oracle uses exact raw timestamp predicates, not the bucket formula for rolling or anchored duration.
        def compare(label,stamps):
            values=','.join("('"+s+"'::timestamptz)" for s in stamps)
            query=f"""SELECT count(*) FROM rule_projection r CROSS JOIN (VALUES {values}) w(n)
            CROSS JOIN LATERAL projected(r.id,w.n) p WHERE p.debit IS DISTINCT FROM rule_debit_facts(r,w.n);"""
            count=int(sql(query)); receipt[label]=count
            if count: raise RuntimeError(label+' mismatch')
        compare('fixed_window_oracle_mismatches', ['2026-03-29 10:30:00+00','2026-03-29 10:30:00.000001+00','2026-03-29 10:00:00+00','2026-10-25 10:30:00+00','2026-12-07 00:00:00+00'])
        prefix="BEGIN; SELECT pg_advisory_xact_lock(714092631); "
        def step(i,action,amount='NULL'):
            return f"SELECT checked_policy_transition({i},1,'{action}',{amount}); "
        i=2000001
        # Place the synthetic send timestamp in an older window before any debit exists.
        # This is fixture construction, not a permitted product mutation.
        sql(prefix+step(i,'open')+step(i,'reserve')+step(i,'authorize')+
            f"UPDATE att SET sent_at='2026-03-29 10:30:00+00' WHERE id={i}; "+step(i,'unknown')+step(i,'close')+'COMMIT;')
        assert sql(f'SELECT held FROM op_totals({i});')=='40000'
        audit('closed_unknown_full_audit')
        sql(prefix+step(i,'settle','0.12500001')+'COMMIT;')
        assert sql(f"SELECT debit||':'||held FROM op_totals({i});")=='125001:0'
        assert sql(prefix+f"SELECT policy_transition({i},1,'settle',0.12500001); COMMIT;").splitlines()[-1]=='f'
        assert_debit(2,'2026-03-29 10:30:00+00',125019)
        assert_debit(6,'2026-03-29 10:30:00+00',125009)
        j=2000002
        sql(prefix+step(j,'open')+step(j,'reserve')+step(j,'close')+'COMMIT;')
        k=2000003
        sql(prefix+step(k,'open')+step(k,'reserve')+step(k,'authorize')+step(k,'settle','0.02500001')+'ROLLBACK;')
        assert sql(f'SELECT count(*) FROM op WHERE id={k};')=='0'
        # Additive rule starts with complete historical attribution, not an empty counter.
        # This is a quiescent single-transaction initialization, not the live publication algorithm.
        sql(prefix+"INSERT INTO rule_projection VALUES(9,'platform',0,'{\"capability\":\"image\"}','rolling',86400,NULL,NULL); SELECT initialize_rule(9); COMMIT;")
        audit('post_settlement_addition_rollback_full_audit')
        compare('after_additive_rule_oracle_mismatches', ['2026-03-29 10:30:00+00','2026-12-07 00:00:00+00'])
        # Read all nine rules per sample, deliberately overinclusive versus a particular operation.
        # No all-rule admission or full product write throughput claim.
        script="BEGIN;\nSET LOCAL lock_timeout='1s';\nSELECT pg_advisory_xact_lock(714092631);\nWITH sample AS MATERIALIZED (SELECT clock_timestamp() AS n) SELECT sum(p.debit),sum(p.held) FROM rule_projection r CROSS JOIN sample s CROSS JOIN LATERAL projected(r.id,s.n) p;\nCOMMIT;\n"
        for clients in (1,8):
            bench('all_policy_projection_read',script,clients,duration=args.seconds)
        script="\\set account random(1,1000)\nSELECT nextval('new_op') AS id \\gset\n"
        for action in ('open','reserve','authorize','settle','close'):
            amount=',0.02500001' if action=='settle' else ''
            script+="BEGIN;\nSET LOCAL lock_timeout='1s';\nSELECT pg_advisory_xact_lock(714092631);\n"+f"SELECT checked_policy_transition(:id,:account,'{action}'{amount});\nCOMMIT;\n"
        for clients in (1,8):
            bench('policy_maintenance_write_cycle',script,clients,duration=args.seconds)
        audit('after_write_full_audit')
        receipt['rule_rows']=int(sql('SELECT count(*) FROM rule_projection;'))
        receipt['bucket_rows']=int(sql('SELECT count(*) FROM rule_bucket;'))
        receipt['projection_bytes']=int(sql("SELECT pg_total_relation_size('rule_projection')+pg_total_relation_size('rule_bucket');"))
        receipt['completed']=True
    except BaseException as e:
        receipt['completed'] = False
        receipt['error'] = repr(e)
        raise
    finally:
        if cid is not None and len(cid) == 64:
            cleaned = run(['docker','rm','-f','-v',cid],timeout=30,check=False)
            receipt['cleanup'] = {'returncode':cleaned.returncode,'stderr':cleaned.stderr}
        out.write_text(json.dumps(receipt,indent=2)+'\n',encoding='utf-8')
        print('Receipt:',out,flush=True)

if __name__ == '__main__':
    main()
