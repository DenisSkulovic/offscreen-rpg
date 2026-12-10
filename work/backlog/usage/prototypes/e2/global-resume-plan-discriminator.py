#!/usr/bin/env python3
"""USG-D01 E2 discriminator 07B: same policy decision, SQL-plan refinement only.
Uses the frozen 07A specimen and its parent. Synthetic paired timing, not product qualification.
"""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import re
import secrets
import signal
import time
import uuid

HERE = Path(__file__).resolve().parent
PARENT = '9e8e46d6735abe8c66865643fb9f791f94fbabe1113bf747dd0a67e4a828847a'
p = HERE / 'global-resume-discriminator.py'
assert hashlib.sha256(p.read_bytes()).hexdigest() == PARENT
spec = importlib.util.spec_from_file_location('resume07a', p)
a = importlib.util.module_from_spec(spec)
spec.loader.exec_module(a)
run = a.run
STAMP = "2026-12-07 12:37:00.123456+00"
NOW = f"'{STAMP}'::timestamptz"
VARIANTS = ('baseline', 'edges', 'edges_antijoin')


def replace_once(text, old, new):
    assert text.count(old) == 1, old[:100]
    return text.replace(old, new, 1)


def candidate(now, variant):
    q = a.candidate(now)
    if variant == 'baseline':
        return q
    assert variant in VARIANTS
    # Collect each needed hour once. Fence the timestamp prefilter from scope joins.
    # Full hours are a superset; the exact per-rule predicates below remain authoritative.
    raw = []
    selector = ' AND '.join(f'(b.{c} IS NULL OR f.{col}=b.{c})' for c, col in
                            [('c','capability'),('ro','route_id'),('pr','provider_id'),('mo','model_id'),('pu','purpose')])
    for bucket, edge in [('lb', 'f.sent_at<b.first_end'), ('ub', 'f.sent_at>=b.second_start')]:
        for kind, scope in [('platform', 'true'), ('account','f.account=b.scope_key'), ('story','f.story_id=b.scope_key')]:
            raw.append(f"SELECT b.rid,f.v FROM roll b JOIN edge_facts f ON f.bin=b.{bucket} AND {scope} AND {selector} "
                       f"AND f.sent_at>b.lo AND f.sent_at<=b.n AND {edge} WHERE b.scope_kind='{kind}'")
    contributions = '''edge_hours AS MATERIALIZED (
 SELECT lb AS bin FROM roll UNION SELECT ub AS bin FROM roll),
edge_facts AS MATERIALIZED (
 SELECT h.bin,t.sent_at,t.v,o.account,o.story_id,o.capability,o.route_id,o.provider_id,o.model_id,o.purpose
 FROM edge_hours h CROSS JOIN s
 JOIN LATERAL (SELECT op_id,sent_at,ceil(actual*1000000) v FROM att
   WHERE state='settled' AND sent_at>=h.bin AND sent_at<h.bin+interval '1 hour' AND sent_at<=s.n) t ON true
 JOIN op o ON o.id=t.op_id),
contrib AS (
 SELECT b.rid,k.debit v FROM bound b JOIN pol_bucket k ON k.gen=b.gen AND k.bucket=b.fixed_bucket WHERE b.binding='ok' AND b.kind<>'rolling'
 UNION ALL SELECT b.rid,k.debit v FROM roll b JOIN pol_bucket k ON k.gen=b.gen AND k.bucket>b.lb AND k.bucket<b.ub
 UNION ALL ''' + '\n UNION ALL '.join(raw) + ')'
    start = q.index('contrib AS (')
    end = q.index(',\ndebit AS (', start)
    q = q[:start] + contributions + q[end:]
    if variant == 'edges_antijoin':
        # FK guarantees every rule belongs to a published scope revision. A rule is current
        # precisely when no newer scope revision exists (including an empty revision).
        q = replace_once(q, '''latest AS (SELECT scope_kind,scope_key,max(revision) AS revision FROM pol_scope_rev GROUP BY 1,2),
eff AS MATERIALIZED (SELECT r.* FROM latest l JOIN pol_rule r USING(scope_kind,scope_key,revision)),''', '''eff AS MATERIALIZED (SELECT r.* FROM pol_rule r WHERE NOT EXISTS (
 SELECT 1 FROM pol_scope_rev newer WHERE newer.scope_kind=r.scope_kind AND newer.scope_key=r.scope_key AND newer.revision>r.revision)),''')
    return q


def evaluation(now, variant):
    return candidate(now, variant) + '\nSELECT row_to_json(verdict) FROM verdict'


def dense_sql(accounts):
    # Offline fixture seed before grouped reconstruction. 10k settled, closed operations
    # spread across current hour and four earlier edge hours; exact sample time fixed.
    return f'''
INSERT INTO op(id,account,cap,open) SELECT 4000000+i,1+(i-1)%{accounts},100000,false FROM generate_series(1,10000) i;
INSERT INTO att(id,op_id,state,bound,actual,sent_at)
SELECT 4000000+i,4000000+i,'settled',40000,0.02500001,
 hour_bin({NOW}) - (ARRAY[0,2,24,168,720])[1+i%5]*interval '1 hour'
 + (CASE WHEN i%5=0 THEN (i/5)%2220 ELSE (i/5*7)%3600 END)*interval '1 second'
FROM generate_series(1,10000) i;
-- Rebuild the parent's unused fixture projections too, so no derived totals are stale.
TRUNCATE totals,days;
INSERT INTO totals SELECT * FROM fact_totals;
INSERT INTO days SELECT * FROM fact_days;
DELETE FROM rule_bucket;
UPDATE rule_projection SET held=NULL;
SELECT initialize_rule(id) FROM rule_projection ORDER BY id;
'''


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--image', default='postgres:18.7-trixie')
    ap.add_argument('--out', type=Path, default=Path.cwd())
    args = ap.parse_args()
    def interrupted(signum, frame):
        raise SystemExit(128+signum)
    signal.signal(signal.SIGTERM, interrupted)
    suffix = uuid.uuid4().hex[:12]
    image = run(['docker','image','inspect','--format','{{.Id}}',args.image]).stdout.strip()
    assert image == 'sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328', image
    receipt = {'experiment':'usg-e2-07b-resume-plan','image':image,'parent_sha256':PARENT,
               'specimen_sha256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
               'sampled_at':STAMP,'profiles':{},'completed':False}
    out = args.out / f'usg-e2-resume-plan-receipt-{suffix}.json'
    cid = None
    session = None

    def sql(db, query, *extra, timeout=150):
        return run(['docker','exec','-i',cid,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',db,*extra],data=query,timeout=timeout).stdout.strip()

    def check(label, actual, expected):
        receipt.setdefault('checks', {})[label] = actual
        if actual != expected:
            raise RuntimeError(f'{label}: {actual!r} != {expected!r}')

    def sample(s, v):
        # Paired read-only decision timing. All variants execute the same verdict query,
        # under the same advisory lock and at the same fixed timestamp. No lane write.
        lines = s.do(f'BEGIN ISOLATION LEVEL READ COMMITTED;\n\\timing on\n{a.LOCK}\n{evaluation(NOW,v)};\nCOMMIT;\n\\timing off', timeout=60)
        times = [float(re.match(r'Time: ([0-9.]+) ms', x).group(1)) for x in lines if x.startswith('Time:')]
        result = json.loads(next(x for x in lines if x.startswith('{')))
        assert len(times) == 3, lines
        return {'lock_wait_ms':times[0],'query_ms':times[1],'after_lock_through_commit_ms':round(sum(times[1:]),3),'verdict':result}

    def compare(db, now, variants):
        q = f"SET statement_timeout='120s'; CREATE TEMP TABLE oracle_rows AS {a.oracle(now)};\n"
        for v in variants:
            q += f'''CREATE TEMP TABLE candidate_rows AS {candidate(now,v)} SELECT rid,held,settled,headroom FROM rules;
SELECT json_build_object('variant','{v}','rows',(SELECT count(*) FROM candidate_rows),'distinct',(SELECT count(DISTINCT rid) FROM candidate_rows),
 'oracle_rows',(SELECT count(*) FROM oracle_rows),'mismatches',(SELECT count(*) FROM candidate_rows c FULL JOIN oracle_rows o USING(rid)
 WHERE c.rid IS NULL OR o.rid IS NULL OR c.held IS DISTINCT FROM o.held OR c.settled IS DISTINCT FROM o.settled OR c.headroom IS DISTINCT FROM o.headroom));
DROP TABLE candidate_rows;
'''
        rows = [json.loads(l) for l in sql(db,q,timeout=240).splitlines() if l.startswith('{')]
        assert len(rows) == len(variants), rows
        for x in rows:
            assert x['mismatches']==0 and x['rows']==x['distinct']==x['oracle_rows'], x
        return rows

    try:
        cid = run(['docker','run','--pull=never','--detach','--rm','--name','usg-e2-spec-'+suffix,
                   '--label','offscreen.specimen=usg-e2-'+suffix,'--network','none','--cpus','2','--memory','768m',
                   '--pids-limit','128','--shm-size','128m','-e','POSTGRES_PASSWORD='+secrets.token_urlsafe(24),image],timeout=30).stdout.strip()
        assert len(cid)==64
        for _ in range(60):
            if run(['docker','exec',cid,'pg_isready','-h','127.0.0.1','-U','postgres'],timeout=5,check=False).returncode==0:
                break
            time.sleep(1)
        else:
            raise RuntimeError('PostgreSQL readiness timeout')
        receipt['version']=sql('postgres','SELECT version();')
        receipt['limits']=json.loads(run(['docker','inspect','--format','{"network":"{{.HostConfig.NetworkMode}}","nano_cpus":{{.HostConfig.NanoCpus}},"memory":{{.HostConfig.Memory}},"pids":{{.HostConfig.PidsLimit}},"ports":{{json .HostConfig.PortBindings}}}',cid]).stdout)
        receipt['settings']=json.loads(sql('postgres',"SELECT json_object_agg(name,setting||coalesce(unit,'')) FROM pg_settings WHERE name IN ('shared_buffers','work_mem','jit','max_parallel_workers_per_gather','default_transaction_isolation');"))
        for accounts, rules in [(1000,4),(9900,20)]:
            base=f'base{accounts}'
            sql('postgres',f'CREATE DATABASE {base};')
            sql(base,"SET statement_timeout='120s';\n"+a.BASE_SQL,'-v','n=100000','-v',f'accounts={accounts}',timeout=240)
            for dense in (False,True):
                db=f'p{accounts}'+('_dense' if dense else '_sparse')
                profile=receipt['profiles'][db]={'accounts':accounts,'rules_per_nonempty_scope':rules,'dense':dense,'completed':False}
                print('PROFILE',db,flush=True)
                sql('postgres',f'CREATE DATABASE {db} TEMPLATE {base};')
                if dense:
                    sql(db,dense_sql(accounts))
                sql(db,"SET statement_timeout='120s';\n"+a.profile_inventory(accounts,rules),timeout=150)
                sql(db,"SET statement_timeout='120s';\n"+a.INIT_SQL,timeout=240)
                sql(db,'VACUUM ANALYZE;',timeout=150)
                profile['inventory']=json.loads(sql(db,"SELECT json_build_object('rules',(SELECT count(*) FROM pol_rule WHERE revision=2),'scopes',(SELECT count(*) FROM pol_scope_rev WHERE revision=2),'bucket_rows',(SELECT count(*) FROM pol_bucket),'bucket_bytes',pg_total_relation_size('pol_bucket'),'operation_rows',(SELECT count(*) FROM op),'seeded_dense_rows',(SELECT count(*) FROM att WHERE id>4000000));"))
                check(db+'.seeded_dense_rows',profile['inventory']['seeded_dense_rows'],10000 if dense else 0)
                # Independent full oracle once per profile, outside timing.
                profile['oracle']=compare(db,NOW,VARIANTS)
                edge_q=candidate(NOW,'edges_antijoin')+" SELECT json_build_object('hour_count',(SELECT count(*) FROM edge_hours),'edge_fact_count',(SELECT count(*) FROM edge_facts),'current_hour_facts',(SELECT count(*) FROM edge_facts WHERE bin=hour_bin((SELECT n FROM s))),'other_hour_facts',(SELECT count(*) FROM edge_facts WHERE bin<>hour_bin((SELECT n FROM s))));"
                profile['edge_counts']=json.loads(sql(db,edge_q,timeout=60))
                if dense:
                    assert profile['edge_counts']['current_hour_facts']>0 and profile['edge_counts']['other_hour_facts']>0
                session=a.Session(cid,db)
                profile['warmup']={v:sample(session,v) for v in VARIANTS}
                profile['samples']={v:[] for v in VARIANTS}
                for i in range(3):
                    for v in VARIANTS[i:]+VARIANTS[:i]:
                        result=sample(session,v)
                        check(db+f'.{v}.{i}.permitted', result['verdict']['permitted'],True)
                        check(db+f'.{v}.{i}.rules', result['verdict']['rules'],profile['inventory']['rules'])
                        profile['samples'][v].append(result)
                profile['plans']={v:sql(db,f"SET statement_timeout='30s'; BEGIN; {a.LOCK} EXPLAIN (ANALYZE, BUFFERS) {evaluation(NOW,v)}; ROLLBACK;",timeout=60) for v in VARIANTS}
                # Negative controls once on maximum dense inventory; use fixed timestamp and rollback.
                if accounts==9900 and dense:
                    far=int(sql(db,f"SELECT rid FROM pol_rule WHERE scope_kind='account' AND scope_key={accounts} AND revision=2 AND rule_key='r0';"))
                    used=int(sql(db,f"SELECT (held+settled)::text FROM ({a.oracle(NOW)}) x WHERE rid={far};",timeout=150))
                    assert used>0
                    for label,mutation,expected in [('zero',f'UPDATE pol_rule SET limit_microusd={used} WHERE rid={far};',True),('negative',f'UPDATE pol_rule SET limit_microusd={used-1} WHERE rid={far};',False),('missing',f'DELETE FROM pol_bucket WHERE gen={far}; DELETE FROM pol_projection WHERE gen={far};',False),('uninitialized',f'UPDATE pol_projection SET held=NULL WHERE gen={far};',False),('missing_platform',"INSERT INTO pol_scope_rev VALUES('platform',0,3);",False)]:
                        r=json.loads(sql(db,f"SET statement_timeout='30s'; BEGIN; {a.LOCK} {mutation} {evaluation(NOW,'edges_antijoin')}; ROLLBACK;",timeout=60).splitlines()[-1])
                        profile.setdefault('controls',{})[label]=r
                        check(db+'.'+label,r['permitted'],expected)
                        if label=='zero': check(db+'.zero.headroom',r['min_headroom'],0)
                        if label=='negative': check(db+'.negative.headroom',r['min_headroom'],-1)
                        if label in ('missing','uninitialized'): check(db+'.'+label+'.count',r[label],1)
                    fresh=json.loads(sql(db,f"BEGIN; {a.LOCK} {evaluation('clock_timestamp()','edges_antijoin')}; COMMIT;",timeout=60).splitlines()[-1])
                    assert fresh['permitted']
                    profile['fresh_sample']=fresh
                    profile['fresh_oracle']=compare(db,"'"+fresh['sampled_at']+"'::timestamptz",('edges_antijoin',))
                session.close(); session=None
                profile['completed']=True
                print(db,'completed',flush=True)
                sql('postgres',f'DROP DATABASE {db};')
            sql('postgres',f'DROP DATABASE {base};')
        receipt['completed']=True
    except BaseException as e:
        receipt['error']=repr(e)[:4000]
        raise
    finally:
        if session is not None: session.close()
        if cid is not None and len(cid)==64:
            result=run(['docker','rm','-f','-v',cid],timeout=60,check=False)
            receipt['cleanup']={'returncode':result.returncode,'stderr':result.stderr}
        out.write_text(json.dumps(receipt,indent=1)+'\n',encoding='utf-8')
        print('Receipt:',out,flush=True)


if __name__=='__main__':
    main()
