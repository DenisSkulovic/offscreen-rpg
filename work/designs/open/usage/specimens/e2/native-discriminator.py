#!/usr/bin/env python3
"""USG-D01 E2 isolated PostgreSQL discriminator. No repo edits, provider calls or ports.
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

BASE = '449e488809bb7aff749c5ca0136fb3d295e3466f'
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
    ap.add_argument('--extended', action='store_true', help='also measure platform lifetime at 1 and 8 clients')
    args = ap.parse_args()
    suffix = uuid.uuid4().hex[:12]
    name = 'usg-e2-spec-' + suffix
    # Resolve exact local image without pulling any artifact. No published ports/network.
    image = run(['docker', 'image', 'inspect', '--format', '{{.Id}}', args.image]).stdout.strip()
    if not image.startswith('sha256:'):
        raise RuntimeError('Expected a local immutable Docker image ID')
    receipt = {'baseline': BASE, 'image': image, 'rows': args.rows, 'seconds': args.seconds,
               'scope': 'synthetic native discriminator; projection-only lock workload, not Usage qualification', 'results': [],
               'extended': args.extended, 'specimen_sha256': hashlib.sha256(pathlib.Path(__file__).read_bytes()).hexdigest()}
    cid = None
    args.out.mkdir(parents=True, exist_ok=True)
    out = args.out / ('usg-e2-native-receipt-' + suffix + '.json')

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
        # Compare platform and sampled accounts across lifetime/short/long windows.
        mismatches = sql("""SELECT count(*) FROM (VALUES (NULL::int),(1),(2),(11),(101),(500),(1000)) s(acct)
        CROSS JOIN (VALUES ('-infinity'::timestamptz),('2026-12-06'::timestamptz),('2026-11-07'::timestamptz)) w(since)
        CROSS JOIN LATERAL original(s.acct,w.since) a CROSS JOIN LATERAL split(s.acct,w.since) b
        WHERE a.debit IS DISTINCT FROM b.debit OR a.held IS DISTINCT FROM b.held;""")
        receipt['projection_mismatches'] = int(mismatches)
        if mismatches != '0':
            raise RuntimeError('Projection mismatch')
        # Deliberately hold the common cap predicate near a tiny ceiling. The per-account-only case is a negative control.
        for mode, begin, lock in [
            ('global', 'BEGIN;', 'SELECT pg_advisory_xact_lock(714092631);'),
            ('account_only_negative', 'BEGIN;', 'SELECT pg_advisory_xact_lock(42,:client_id);'),
            ('serializable', 'BEGIN ISOLATION LEVEL SERIALIZABLE;', ''),
        ]:
            sql('TRUNCATE reservations;')
            script = begin+'\n'+lock+"\nSELECT coalesce(sum(amount),0) AS used FROM reservations \\gset\nSELECT pg_sleep(0.08);\n\\if :used < 5\nINSERT INTO reservations VALUES (:client_id,1);\n\\endif\nCOMMIT;\n"
            p = bench('cap_'+mode, script, 16, transactions=1)
            count = int(sql('SELECT coalesce(sum(amount),0) FROM reservations;'))
            receipt['results'][-1]['committed_reservations'] = count
            if mode == 'account_only_negative':
                receipt['results'][-1]['negative_control_discriminated'] = count > 5
            if mode != 'account_only_negative' and count > 5:
                raise RuntimeError('Cap exceeded in '+mode)
            if mode == 'global' and (p.returncode or count != 5):
                raise RuntimeError('Global cap positive control failed')
            if mode == 'serializable' and count < 1:
                raise RuntimeError('Serializable control made no progress')
            print('committed reservations:', count, flush=True)
        # A platform plus account projection under the same advisory lock. No durable writes here:
        # this measures query/queue costs, not full T0, real operation throughput or provider latency.
        for clients in (1, 8, 24):
            for fn in ('original','split'):
                script = "\\set account random(1,1000)\nBEGIN;\nSET LOCAL lock_timeout='1s';\nSELECT pg_advisory_xact_lock(714092631);\n"
                script += f"SELECT * FROM {fn}(NULL,'2026-12-06');\nSELECT * FROM {fn}(:account,'-infinity');\nCOMMIT;\n"
                bench('projection_'+fn, script, clients, duration=args.seconds)
        if args.extended:
            # Worst relevant window: all settled history in both platform and account rules.
            # Same facts, lock, duration, workload and indexes for both variants.
            for clients in (1, 8):
                for fn in ('original', 'split'):
                    script = "\\set account random(1,1000)\nBEGIN;\nSET LOCAL lock_timeout='1s';\nSELECT pg_advisory_xact_lock(714092631);\n"
                    script += f"SELECT * FROM {fn}(NULL,'-infinity');\nSELECT * FROM {fn}(:account,'-infinity');\nCOMMIT;\n"
                    bench('lifetime_'+fn, script, clients, duration=args.seconds)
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
