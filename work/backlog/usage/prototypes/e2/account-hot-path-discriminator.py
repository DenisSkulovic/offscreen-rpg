#!/usr/bin/env python3
"""USG-D01 E2 discriminator 08. Account/platform-only financial hot path.
Synthetic SQL, not production migrations, native Usage/Story Play/Temporal qualification.
Reuse 07A/B inventory, exact projections, and timestamp-first joins. One local disposable PG.
"""
import argparse
import concurrent.futures
import hashlib
import importlib.util
import json
from pathlib import Path
import re
import secrets
import signal
import threading
import time
import uuid

HERE = Path(__file__).resolve().parent
PARENT = '60957fd438414db5f96386519731eb2757daaa77614c575c2af274b16f9794f7'
p = HERE / 'global-resume-plan-discriminator.py'
assert hashlib.sha256(p.read_bytes()).hexdigest() == PARENT
spec = importlib.util.spec_from_file_location('resume07b', p)
b = importlib.util.module_from_spec(spec)
spec.loader.exec_module(b)
a = b.a
run = a.run
ACCOUNTS = 10000
CAP = 300000
OPENING_CAP = 100000


def between(s, start, end):
    assert s.count(start) == 1 and s.count(end) == 1, (start, end)
    i = s.index(start)
    return s[i:s.index(end, i)]


def schema():
    # Reuse facts, not the old mandatory totals/days and redundant rule projections.
    s = a.parent.SCHEMA
    facts = s[:s.index('CREATE FUNCTION original(')] + between(s, '-- Exact boundary fixtures', '-- Mandatory-rule discriminator only:')
    facts += between(s, 'CREATE FUNCTION op_totals(', '-- Caller holds the same global xact lock')
    facts += between(s, 'CREATE FUNCTION hour_bin(', 'CREATE FUNCTION bucket_of(')
    facts = b.replace_once(facts, '1 + i % 1000', '1 + i % :accounts')
    normalized = between(a.BASE_SQL, 'ALTER TABLE op\n ADD COLUMN', '-- Fixture writer:')
    normalized = b.replace_once(normalized,
        "ADD COLUMN purpose text GENERATED ALWAYS AS (CASE WHEN account%2=1 THEN 'story' ELSE 'support' END) STORED;",
        "ADD COLUMN purpose text;\nUPDATE op SET purpose=CASE WHEN account%2=1 THEN 'story' ELSE 'support' END;\nALTER TABLE op ALTER COLUMN purpose SET NOT NULL;")
    return facts + normalized + r'''
ALTER TABLE att ADD COLUMN lane_id int NOT NULL DEFAULT 0, ADD COLUMN effect_id text;
-- Historical uncertainty belongs to a distinct synthetic namespace; no product lane reset.
CREATE INDEX att_live_slots ON att(lane_id) WHERE state IN ('dispatch_committed','uncertain');
CREATE UNIQUE INDEX att_live_single ON att(op_id) WHERE lane_id=1 AND state IN ('dispatch_committed','uncertain');
CREATE UNIQUE INDEX att_live_effect ON att(lane_id,effect_id) WHERE effect_id IS NOT NULL;
CREATE TABLE phase_witness(op_id bigint REFERENCES op(id), step int, kind text, PRIMARY KEY(op_id,step,kind));
CREATE FUNCTION phase_dims(oid bigint, acct int, pu text) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
 SELECT jsonb_build_object('capability',CASE WHEN oid%2=1 THEN 'text' ELSE 'image' END,
  'routeId','route-'||(oid%3),'providerId','provider-'||(acct%2),
  'modelId','model-'||(oid%5),'purpose',pu)
$$;
CREATE FUNCTION scoped_rules(acct int) RETURNS SETOF pol_rule LANGUAGE sql STABLE AS $$
 SELECT r.* FROM pol_rule r WHERE r.scope_kind='platform' AND r.scope_key=0 AND r.revision=(SELECT max(s.revision) FROM pol_scope_rev s WHERE s.scope_kind='platform' AND s.scope_key=0)
 UNION ALL
 SELECT r.* FROM pol_rule r WHERE r.scope_kind='account' AND r.scope_key=acct AND r.revision=(SELECT max(s.revision) FROM pol_scope_rev s WHERE s.scope_kind='account' AND s.scope_key=acct)
$$;
'''


def inventory(per_scope):
    q = a.profile_inventory(ACCOUNTS, per_scope)
    q = b.replace_once(q, " UNION ALL SELECT 'story',g FROM generate_series(1,100) g UNION ALL SELECT 'story',100000", '')
    # All rules apply in the worst-case stress profile except two purpose-specific keys.
    # Set definitions before any projection is built; not a policy mutation of live data.
    return q + "\nUPDATE pol_rule SET selector=CASE rule_key WHEN 'r2' THEN '{\"purpose\":\"story\"}'::jsonb WHEN 'r5' THEN '{\"purpose\":\"support\"}'::jsonb ELSE '{}'::jsonb END;\n"


def edge_query(now, local=False):
    q = b.candidate(now, 'edges')
    # Story identity retained in the facts. No story scope is in the new inventory.
    q, n = re.subn(r"\n UNION ALL SELECT b\.rid,f\.v FROM roll b JOIN edge_facts f[^\n]*WHERE b\.scope_kind='story'", '', q)
    assert n == 2, n
    if local:
        q = b.replace_once(q, 'latest AS (SELECT scope_kind,scope_key,max(revision) AS revision FROM pol_scope_rev GROUP BY 1,2),\neff AS MATERIALIZED (SELECT r.* FROM latest l JOIN pol_rule r USING(scope_kind,scope_key,revision)),',
                           'eff AS MATERIALIZED (SELECT * FROM scoped_rules(p_acct)),')
        q = b.replace_once(q, 'FROM eff e CROSS JOIN s LEFT JOIN pol_projection p ON p.gen=e.gen),',
            "FROM eff e CROSS JOIN s LEFT JOIN pol_projection p ON p.gen=e.gen WHERE phase_dims(p_oid,p_acct,p_purpose) @> e.selector OR (p_opening IS NOT NULL AND phase_dims(p_oid,p_acct,'support') @> e.selector)),")
    return q


def budget_query():
    return edge_query('p_now', True) + ''',
account_complete AS (SELECT coalesce(bool_or(kind='lifetime' AND selector='{}'),false) complete FROM eff WHERE scope_kind='account')
SELECT (SELECT complete FROM platform) AND (SELECT complete FROM account_complete)
 AND NOT EXISTS(SELECT 1 FROM rules x JOIN eff e USING(rid) WHERE x.binding<>'ok' OR x.headroom IS NULL OR x.headroom <
  (CASE WHEN phase_dims(p_oid,p_acct,p_purpose) @> e.selector THEN p_need ELSE 0 END) +
  (CASE WHEN p_opening IS NOT NULL AND phase_dims(p_oid,p_acct,'support') @> e.selector THEN p_opening ELSE 0 END))
'''


def budget_function():
    return 'CREATE FUNCTION budget(p_acct int,p_oid bigint,p_purpose text,p_need numeric,p_opening numeric,p_now timestamptz) RETURNS boolean LANGUAGE sql STABLE AS $$\n' + budget_query() + '\n$$;\n'


HOT_SQL = r'''
-- Call only within the scratch finance-lock transaction. Ordinary healthy path only:
-- no attempt at implementing operator, incident, transport, Run or Story Play authority.
CREATE FUNCTION hot_step(p_oid bigint,p_acct int,p_step int,p_action text,p_final bool DEFAULT false) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE n timestamptz:=clock_timestamp(); old_h numeric:=0; new_h numeric; old_a numeric:=0; new_a numeric;
 aid bigint:=p_oid*10+p_step; amt numeric:=0.02500001; stamp timestamptz; dims jsonb; o op%ROWTYPE; total_bound numeric;
BEGIN
 IF p_action='T0' THEN
   IF EXISTS(SELECT 1 FROM op WHERE id=p_oid) THEN RETURN false; END IF;
   IF budget(p_acct,p_oid,'story',300000,100000,n) IS DISTINCT FROM true THEN RETURN false; END IF;
   INSERT INTO op(id,account,cap,open,purpose) VALUES(p_oid,p_acct,300000,true,'story');
 ELSE
   SELECT * INTO o FROM op WHERE id=p_oid AND account=p_acct;
   IF NOT FOUND THEN RETURN false; END IF;
   SELECT debit,held INTO STRICT old_a,old_h FROM op_totals(p_oid);
   IF p_action IN ('T1','T2') THEN
     IF NOT o.open OR budget(p_acct,p_oid,o.purpose,0,NULL,n) IS DISTINCT FROM true THEN RETURN false; END IF;
   END IF;
   IF p_action='T1' THEN
     SELECT coalesce(sum(bound) FILTER(WHERE state IN ('reserved','dispatch_committed','uncertain')),0) INTO total_bound FROM att WHERE op_id=p_oid;
     IF old_a+total_bound+40000>o.cap THEN RETURN false; END IF;
     INSERT INTO att(id,op_id,state,bound,actual,sent_at,lane_id) VALUES(aid,p_oid,'reserved',40000,NULL,n,1) ON CONFLICT DO NOTHING;
     IF NOT FOUND THEN RETURN false; END IF;
   ELSIF p_action='T2' THEN
     IF (SELECT count(*) FROM att WHERE lane_id=1 AND state IN ('dispatch_committed','uncertain'))>=32 OR
        EXISTS(SELECT 1 FROM att WHERE op_id=p_oid AND state IN ('dispatch_committed','uncertain')) THEN RETURN false; END IF;
     UPDATE att SET state='dispatch_committed',sent_at=n WHERE id=aid AND op_id=p_oid AND state='reserved';
     IF NOT FOUND THEN RETURN false; END IF;
   ELSIF p_action='early' THEN
     UPDATE att SET effect_id='effect-'||aid WHERE id=aid AND op_id=p_oid AND state='dispatch_committed' AND effect_id IS NULL;
     IF NOT FOUND THEN RETURN false; END IF;
   ELSIF p_action='B' THEN
     UPDATE att SET state='settled',actual=amt WHERE id=aid AND op_id=p_oid AND state='dispatch_committed' AND effect_id='effect-'||aid RETURNING sent_at INTO stamp;
     IF NOT FOUND THEN RETURN false; END IF;
     IF p_final THEN
       UPDATE op SET open=false WHERE id=p_oid AND open;
       UPDATE att SET state='released' WHERE op_id=p_oid AND state='reserved';
       IF EXISTS(SELECT 1 FROM att WHERE op_id=p_oid AND state IN ('reserved','dispatch_committed','uncertain')) THEN RAISE EXCEPTION 'clearance refused'; END IF;
     END IF;
   ELSE RAISE EXCEPTION 'bad action %',p_action;
   END IF;
 END IF;
 SELECT * INTO STRICT o FROM op WHERE id=p_oid;
 SELECT debit,held INTO STRICT new_a,new_h FROM op_totals(p_oid);
 dims:=phase_dims(o.id,o.account,o.purpose);
 -- No writes for zero H delta, including reserve, authorize, compatible early ID.
 IF new_h<>old_h THEN
   UPDATE pol_projection p SET held=p.held+new_h-old_h FROM scoped_rules(p_acct) r WHERE p.gen=r.gen AND dims @> r.selector;
 END IF;
 IF p_action='B' THEN
   INSERT INTO pol_bucket SELECT r.gen,CASE r.kind WHEN 'lifetime' THEN '-infinity'::timestamptz
     WHEN 'local_day' THEN date_trunc('day',stamp AT TIME ZONE 'Europe/Vilnius') AT TIME ZONE 'Europe/Vilnius'
     WHEN 'anchored_duration' THEN date_bin(make_interval(secs=>r.duration_seconds),stamp,r.anchor) ELSE hour_bin(stamp) END,ceil(amt*1000000)
   FROM scoped_rules(p_acct) r WHERE dims @> r.selector
   ON CONFLICT(gen,bucket) DO UPDATE SET debit=pol_bucket.debit+excluded.debit;
 END IF;
 -- A single small atomic witness stands in for domain/observation writes, NOT their cost or authority proof.
 INSERT INTO phase_witness VALUES(p_oid,p_step,p_action);
 RETURN true;
END $$;
'''


def raw_oracle(now):
    # The independent 07A raw-fact oracle uses direct time predicates and sums.
    # Purpose is now an immutable explicit fact; all other synthetic dimensions are unchanged.
    return b.replace_once(a.oracle(now), "CASE WHEN o.account%2=1 THEN 'story' ELSE 'support' END", 'o.purpose')


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--image', default='postgres:18.7-trixie')
    ap.add_argument('--out', type=Path, default=Path.cwd())
    args = ap.parse_args()
    suffix = uuid.uuid4().hex[:12]
    image = run(['docker','image','inspect','--format','{{.Id}}',args.image]).stdout.strip()
    assert image == 'sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328', image
    receipt = {'experiment':'usg-e2-08-account-hot-path','image':image,'specimen_sha256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
               'parent_sha256':PARENT,'profiles':{},'completed':False}
    out = args.out / f'usg-e2-hot-path-{suffix}.json'
    cid = None
    stop=threading.Event()
    def interrupted(sig, frame):
        stop.set()
        raise SystemExit(128+sig)
    signal.signal(signal.SIGTERM, interrupted)

    def sql(db, query, *extra, timeout=150):
        return run(['docker','exec','-i',cid,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',db,*extra],data=query,timeout=timeout).stdout.strip()

    def check(label, actual, expected):
        receipt.setdefault('checks',{})[label]=actual
        if actual != expected:
            raise RuntimeError(f'{label}: {actual!r} != {expected!r}')

    def audit(db):
        stamp=sql(db,"SELECT clock_timestamp()::text;")
        now="'"+stamp+"'::timestamptz"
        query=f"""SET statement_timeout='120s';
CREATE TEMP TABLE c AS {edge_query(now)} SELECT rid,held,settled,headroom FROM rules;
CREATE TEMP TABLE x AS {raw_oracle(now)};
SELECT json_build_object('rows',(SELECT count(*) FROM c),'oracle_rows',(SELECT count(*) FROM x),'mismatches',(SELECT count(*) FROM c FULL JOIN x USING(rid) WHERE c.rid IS NULL OR x.rid IS NULL OR (c.held,c.settled,c.headroom) IS DISTINCT FROM (x.held,x.settled,x.headroom)));
"""
        return json.loads(sql(db,query,timeout=240).splitlines()[-1])

    def worker(db, jobs, steps, rows):
        session=None
        try:
            session=a.Session(cid,db)
            session.do("SET lock_timeout='1s'; SET statement_timeout='10s';")
            for oid,acct in jobs:
                phases=[(0,'T0',False)]+[(s,kind,s==steps and kind=='B') for s in range(1,steps+1) for kind in ('T1','T2','early','B')]
                for step,kind,final in phases:
                    if stop.is_set(): return
                    begin=time.monotonic()
                    try:
                        lines=session.do(f"BEGIN;\n\\timing on\n{a.LOCK}\nSELECT hot_step({oid},{acct},{step},'{kind}',{str(final).lower()});\nCOMMIT;\n\\timing off",timeout=30)
                    except Exception as e:
                        rows.append({'op':oid,'step':step,'phase':kind,'error':repr(e)})
                        raise
                    times=[float(re.match(r'Time: ([0-9.]+) ms',line).group(1)) for line in lines if line.startswith('Time:')]
                    if len(times)!=3 or 't' not in lines:
                        rows.append({'op':oid,'step':step,'phase':kind,'unexpected_output':lines})
                        raise RuntimeError(f'{oid}/{step}/{kind}: {lines!r}')
                    rows.append({'op':oid,'step':step,'phase':kind,'wait_ms':times[0],'body_ms':times[1],'hold_proxy_ms':round(sum(times[1:]),3),'client_ms':round((time.monotonic()-begin)*1000,3)})
        except BaseException:
            stop.set()
            raise
        finally:
            if session is not None: session.close()

    try:
        cid=run(['docker','run','--pull=never','--detach','--rm','--name','usg-e2-spec-'+suffix,'--label','offscreen.specimen=usg-e2-'+suffix,
                 '--network','none','--cpus','2','--memory','768m','--pids-limit','128','--shm-size','128m','-e','POSTGRES_PASSWORD='+secrets.token_urlsafe(24),image],timeout=30).stdout.strip()
        assert len(cid)==64
        print('Owned container:',cid,flush=True)
        for _ in range(60):
            if run(['docker','exec',cid,'pg_isready','-h','127.0.0.1','-U','postgres'],timeout=5,check=False).returncode==0: break
            time.sleep(1)
        else: raise RuntimeError('PG readiness timeout')
        receipt['version']=sql('postgres','SELECT version();')
        receipt['limits']=json.loads(run(['docker','inspect','--format','{"network":"{{.HostConfig.NetworkMode}}","nano_cpus":{{.HostConfig.NanoCpus}},"memory":{{.HostConfig.Memory}},"pids":{{.HostConfig.PidsLimit}},"ports":{{json .HostConfig.PortBindings}}}',cid]).stdout)
        receipt['settings']=json.loads(sql('postgres',"SELECT json_object_agg(name,setting||coalesce(unit,'')) FROM pg_settings WHERE name IN ('shared_buffers','work_mem','jit','max_parallel_workers_per_gather','default_transaction_isolation');"))
        sql('postgres','CREATE DATABASE base08;')
        sql('base08',"SET statement_timeout='120s';\n"+schema(),'-v','n=100000','-v',f'accounts={ACCOUNTS}',timeout=240)
        # Dense facts use the current actual DB hour, not a stale hard-coded sample.
        sql('base08',f"""INSERT INTO op(id,account,cap,open,purpose) SELECT 4000000+i,1+(i-1)%{ACCOUNTS},100000,false,CASE WHEN i%2=1 THEN 'story' ELSE 'support' END FROM generate_series(1,10000) i;
INSERT INTO att(id,op_id,state,bound,actual,sent_at) SELECT 4000000+i,4000000+i,'settled',40000,0.02500001,
 statement_timestamp()-(1+i%3600)*interval '1 second' FROM generate_series(1,10000) i;""")
        for rules in (4,20):
            db=f'p{rules}'
            profile=receipt['profiles'][db]={'rules_per_scope':rules,'completed':False,'runs':[]}
            sql('postgres',f'CREATE DATABASE {db} TEMPLATE base08;')
            sql(db,"SET statement_timeout='120s';\n"+inventory(rules)+a.INIT_SQL,timeout=240)
            sql(db,budget_function()+HOT_SQL+'\nVACUUM ANALYZE;',timeout=150)
            profile['inventory']=json.loads(sql(db,"SELECT json_build_object('scopes',(SELECT count(*) FROM pol_scope_rev WHERE revision=2),'rules',(SELECT count(*) FROM pol_rule WHERE revision=2),'story_rules',(SELECT count(*) FROM pol_rule WHERE scope_kind='story'),'ops',(SELECT count(*) FROM op),'buckets',(SELECT count(*) FROM pol_bucket),'bytes',pg_total_relation_size('pol_bucket'))"))
            check(db+'.rules',profile['inventory']['rules'],(ACCOUNTS+1)*rules)
            check(db+'.story_rules',profile['inventory']['story_rules'],0)
            profile['before']=audit(db)
            check(db+'.before',profile['before']['mismatches'],0)
            check(db+'.before.rows',profile['before']['rows'],(ACCOUNTS+1)*rules)
            check(db+'.before.oracle_rows',profile['before']['oracle_rows'],(ACCOUNTS+1)*rules)
            # Targeted exact combined affordability and bad-binding controls, all rolled back.
            # Rules r0 (shared lifetime), r2 (initialization-only anchored duration), r5 (opening-only day if present).
            for key,need in [('r0',CAP+OPENING_CAP),('r2',CAP)]+([('r5',OPENING_CAP)] if rules==20 else []):
                for offset,expected in [(0,'t'),(-1,'f')]:
                    oracle=b.replace_once(raw_oracle('(SELECT n FROM now08)'), "FROM pol_rule x WHERE x.revision=", f"FROM pol_rule x WHERE x.scope_kind='account' AND x.scope_key=1 AND x.rule_key='{key}' AND x.revision=")
                    q=f"""BEGIN; {a.LOCK} CREATE TEMP TABLE now08 AS SELECT clock_timestamp() n;
UPDATE pol_rule r SET limit_microusd=r.limit_microusd-x.headroom+{need+offset} FROM ({oracle}) x WHERE r.rid=x.rid AND r.scope_kind='account' AND r.scope_key=1 AND r.rule_key='{key}' AND r.revision=2;
SELECT budget(1,9000000,'story',{CAP},{OPENING_CAP},(SELECT n FROM now08)); ROLLBACK;"""
                    check(db+'.'+key+'.'+str(offset),sql(db,q,timeout=60).splitlines()[-1],expected)
            for label,mutation in [('missing','DELETE FROM pol_bucket WHERE gen=(SELECT gen FROM scoped_rules(1) WHERE scope_kind=\'account\' AND rule_key=\'r0\'); DELETE FROM pol_projection WHERE gen=(SELECT gen FROM scoped_rules(1) WHERE scope_kind=\'account\' AND rule_key=\'r0\');'),('uninitialized',"UPDATE pol_projection SET held=NULL WHERE gen=(SELECT gen FROM scoped_rules(1) WHERE scope_kind='account' AND rule_key='r0');"),('missing_account',"INSERT INTO pol_scope_rev VALUES('account',1,3);")]:
                check(db+'.'+label,sql(db,f"BEGIN; {a.LOCK} {mutation} SELECT budget(1,9000000,'story',300000,100000,clock_timestamp()); ROLLBACK;").splitlines()[-1],'f')
            if rules==20:
                sample=a.Session(cid,db)
                try:
                    lines=sample.do(f"BEGIN;\n\\timing on\n{a.LOCK}\n{edge_query('clock_timestamp()')} SELECT row_to_json(verdict) FROM verdict;\nCOMMIT;\n\\timing off",timeout=60)
                    profile['global_resume_sample']=lines
                    check(db+'.global_healthy',json.loads(next(x for x in lines if x.startswith('{')))['permitted'],True)
                finally:
                    sample.close()
                for label,mutation in [('negative_far',"UPDATE pol_rule SET limit_microusd=0 WHERE scope_kind='account' AND scope_key=10000 AND rule_key='r0' AND revision=2;"),('missing_far',"DELETE FROM pol_bucket WHERE gen=(SELECT gen FROM scoped_rules(10000) WHERE scope_kind='account' AND rule_key='r0'); DELETE FROM pol_projection WHERE gen=(SELECT gen FROM scoped_rules(10000) WHERE scope_kind='account' AND rule_key='r0');"),('uninitialized_far',"UPDATE pol_projection SET held=NULL WHERE gen=(SELECT gen FROM scoped_rules(10000) WHERE scope_kind='account' AND rule_key='r0');")]:
                    result=json.loads(sql(db,f"BEGIN; {a.LOCK} {mutation} {edge_query('clock_timestamp()')} SELECT row_to_json(verdict) FROM verdict; ROLLBACK;",timeout=60).splitlines()[-1])
                    profile.setdefault('global_controls',{})[label]=result
                    check(db+'.global.'+label,result['permitted'],False)
            baseid=10000000
            # Same inventory; distinct task identities. One warm-up, then finite closed-loop cohorts.
            profile['warmup']=[]
            worker(db,[(baseid+1,1)],1,profile['warmup'])
            plan=budget_query()
            for k,v in {'p_acct':'1','p_oid':'9000000','p_purpose':"'story'",'p_need':'300000','p_opening':'100000','p_now':'clock_timestamp()'}.items():
                plan=re.sub(r"\b"+k+r"\b",v,plan)
            profile['T0_plan']=sql(db,f"BEGIN; {a.LOCK} EXPLAIN (ANALYZE,BUFFERS) {plan}; ROLLBACK;",timeout=60)
            baseid+=1000
            for steps,clients,hot in [(1,1,False),(1,8,False),(3,8,False),(3,24,True)]:
                jobs=[(baseid+i,1 if hot else 1+(i*997)%ACCOUNTS) for i in range(96)]
                baseid+=1000
                started=time.monotonic()
                group={'steps':steps,'clients':clients,'hot_payer':hot,'tasks_requested':96,'completed':False,'samples_by_worker':[[] for _ in range(clients)]}
                profile['runs'].append(group)
                try:
                    with concurrent.futures.ThreadPoolExecutor(max_workers=clients) as ex:
                        futures=[ex.submit(worker,db,jobs[i::clients],steps,group['samples_by_worker'][i]) for i in range(clients)]
                        for f in futures: f.result()
                finally:
                    group['elapsed_s']=time.monotonic()-started
                rows=[row for w in group['samples_by_worker'] for row in w]
                check(f'{db}.{steps}.{clients}.count',len(rows),96*(1+4*steps))
                group.update({'completed':True,'tasks':96,'tasks_per_s':96/group['elapsed_s']})
            profile['after']=audit(db)
            check(db+'.after',profile['after']['mismatches'],0)
            check(db+'.after.rows',profile['after']['rows'],(ACCOUNTS+1)*rules)
            check(db+'.after.oracle_rows',profile['after']['oracle_rows'],(ACCOUNTS+1)*rules)
            check(db+'.open_new',sql(db,"SELECT count(*) FROM op WHERE id>=10000000 AND open;"),'0')
            check(db+'.pending_new',sql(db,"SELECT count(*) FROM att WHERE lane_id=1 AND state IN ('reserved','dispatch_committed','uncertain');"),'0')
            check(db+'.new_effects',sql(db,"SELECT count(*) FROM att WHERE lane_id=1 AND state='settled' AND effect_id IS NOT NULL;"),str(1+96*(1+1+3+3)))
            check(db+'.per_task_final',sql(db,"SELECT count(*) FROM op o CROSS JOIN LATERAL op_totals(o.id) t WHERE o.id>=10000000 AND (t.held<>0 OR t.debit<>(SELECT count(*)*25001 FROM att WHERE op_id=o.id AND lane_id=1));"),'0')
            profile['completed']=True
            print(db,'completed',flush=True)
            sql('postgres',f'DROP DATABASE {db};')
        receipt['completed']=True
    except BaseException as e:
        receipt['error']=repr(e)[:4000]
        raise
    finally:
        if cid is not None and len(cid)==64:
            result=run(['docker','rm','-f','-v',cid],timeout=60,check=False)
            receipt['cleanup']={'returncode':result.returncode,'stderr':result.stderr}
        out.write_text(json.dumps(receipt,indent=1)+'\n',encoding='utf-8')
        print('Receipt:',out,flush=True)


if __name__=='__main__':
    main()
