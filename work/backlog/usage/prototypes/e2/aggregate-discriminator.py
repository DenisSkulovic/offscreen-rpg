#!/usr/bin/env python3
"""USG-D01 E2 transactional aggregate discriminator. No repo edits, provider calls or ports.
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

BASE = 'c6b694665737486d608ad7c6d44dbabca1837c27'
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
'''


def run(cmd, *, data=None, timeout=120, check=True):
    p = subprocess.run(cmd, input=data, text=True, capture_output=True, timeout=timeout)
    if check and p.returncode:
        raise RuntimeError(f'{cmd[:4]} exit={p.returncode}: {p.stderr[-3000:]}')
    return p


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--image', default='postgres:18.7-trixie')
    ap.add_argument('--rows', type=int, choices=[100_000, 1_000_000], default=1_000_000)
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
               'scope': 'synthetic mandatory-rule aggregate and write-cycle discriminator; not Usage qualification', 'results': [],
               'specimen_sha256': hashlib.sha256(pathlib.Path(__file__).read_bytes()).hexdigest()}
    cid = None
    args.out.mkdir(parents=True, exist_ok=True)
    out = args.out / ('usg-e2-aggregate-receipt-' + suffix + '.json')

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
        # Full aggregate reconstruction, before/after actual writes (not sampled equality).
        def audit(label):
            value = int(sql('SELECT audit_mismatches();'))
            receipt[label] = value
            if value: raise RuntimeError(label+' mismatch')
        audit('initial_mismatches')
        # Finite adverse cases: old unknown stays held after close, late settle, duplicate,
        # overrun, unsent release and rollback. Fixed synthetic IDs are outside seeded range.
        prefix = "BEGIN; SELECT pg_advisory_xact_lock(714092631); "
        def step(i, action, amount='NULL'):
            return f"SELECT checked_transition({i},1,'{action}',{amount}); "
        i=2000001
        sql(prefix+step(i,'open')+step(i,'reserve')+step(i,'authorize')+step(i,'unknown')+step(i,'close')+'COMMIT;')
        assert sql(f'SELECT held FROM op_totals({i});')=='40000'
        audit('closed_unknown_mismatches')
        sql(prefix+step(i,'settle','0.12500001')+'COMMIT;')
        assert sql(f'SELECT debit||\':\'||held FROM op_totals({i});')=='125001:0'
        assert sql(prefix+f"SELECT transition({i},1,'settle',0.12500001); COMMIT;").splitlines()[-1]=='f'
        j=2000002
        sql(prefix+step(j,'open')+step(j,'reserve')+step(j,'close')+'COMMIT;')
        assert sql(f'SELECT held FROM op_totals({j});')=='0'
        k=2000003
        sql(prefix+step(k,'open')+step(k,'reserve')+step(k,'authorize')+step(k,'settle','0.02500001')+'ROLLBACK;')
        assert sql(f'SELECT count(*) FROM op WHERE id={k};')=='0'
        audit('adverse_mismatches')
        # Near-cap race: 16 distinct accounts, exactly five new caps available.
        ceiling=sql('SELECT debit+held+500000 FROM totals WHERE scope_account=0;')
        script=prefix+f"SELECT transition(2100000+:client_id,1+:client_id,'open',NULL,{ceiling}); COMMIT;\n"
        p=bench('aggregate_cap_race',script,16,transactions=1)
        n=int(sql('SELECT count(*) FROM op WHERE id>=2100000 AND id<2100016;'))
        receipt['cap_race_admitted']=n
        if p.returncode or n!=5: raise RuntimeError('aggregate common cap race failed')
        audit('cap_race_mismatches')
        # Read-only comparison: exactly same mandatory totals, same global lock.
        for clients in (1,8,24):
            for label,reads in [('fact', "SELECT * FROM split(NULL,'-infinity');\nSELECT * FROM split(:account,'-infinity');\nSELECT * FROM split(NULL,((clock_timestamp() AT TIME ZONE 'Europe/Vilnius')::date::timestamp AT TIME ZONE 'Europe/Vilnius'));\n"),
              ('aggregate',"SELECT debit,held FROM totals WHERE scope_account=0;\nSELECT debit,held FROM totals WHERE scope_account=:account;\nSELECT coalesce((SELECT debit FROM days WHERE day=(clock_timestamp() AT TIME ZONE 'Europe/Vilnius')::date),0),held FROM totals WHERE scope_account=0;\n")]:
                script="\\set account random(1,1000)\nBEGIN;\nSET LOCAL lock_timeout='1s';\nSELECT pg_advisory_xact_lock(714092631);\n"+reads+'COMMIT;\n'
                bench('mandatory_read_'+label,script,clients,duration=args.seconds)
        # Mixed writes: each pgbench iteration is five separately committed financial
        # transactions (open, reserve, authorize, settle, close). No artificial sleeps.
        # Use full reconstruction after every case, not a read-only speed claim.
        script="\\set account random(1,1000)\nSELECT nextval('new_op') AS id \\gset\n"
        for action in ('open','reserve','authorize','settle','close'):
            amount=',0.02500001' if action=='settle' else ''
            script+="BEGIN;\nSET LOCAL lock_timeout='1s';\nSELECT pg_advisory_xact_lock(714092631);\n"+f"SELECT checked_transition(:id,:account,'{action}'{amount});\nCOMMIT;\n"
        for clients in (1,8,24):
            p=bench('aggregate_write_cycle',script,clients,duration=args.seconds)
            audit('after_write_'+str(clients)+'_mismatches')
        receipt['aggregate_bytes']=int(sql("SELECT pg_total_relation_size('totals')+pg_total_relation_size('days');"))
        receipt['aggregate_rows']=int(sql('SELECT (SELECT count(*) FROM totals)+(SELECT count(*) FROM days);'))
        receipt['db_size_bytes'] = int(sql("SELECT pg_database_size('postgres');"))
        receipt['completed'] = True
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
