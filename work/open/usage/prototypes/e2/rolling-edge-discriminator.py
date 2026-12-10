#!/usr/bin/env python3
"""USG-D01 E2 08B: exact rolling edges, hour vs hour+minute.
Scratch SQL, not product qualification. Compare identical read inputs; measure
settlement statement cost under rollback and verify one committed candidate write.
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
PARENT = '554fb0720da6b0c7c68ce0991d3e9adc4dda105a1dd412a86b8c8a145f9aa7f0'
p = HERE / 'account-hot-path-discriminator.py'
assert hashlib.sha256(p.read_bytes()).hexdigest() == PARENT
spec = importlib.util.spec_from_file_location('hot08', p)
h = importlib.util.module_from_spec(spec)
spec.loader.exec_module(h)
a, b, run = h.a, h.b, h.run
STAMP = "2026-12-07 12:37:30.123456+00"
NOW = f"'{STAMP}'::timestamptz"
VARIANTS = ('hour', 'two_level')


def candidate(q):
    # Full hours unchanged. Full minutes ONLY in the two partial edge hours.
    # The two raw minute ranges retain exact exclusive/inclusive endpoints.
    q = b.replace_once(q, "greatest(hour_bin(b.n),hour_bin(b.lo)+interval '1 hour') second_start FROM bound b",
        "greatest(hour_bin(b.n),hour_bin(b.lo)+interval '1 hour') second_start, minute_bin(b.lo) lm, minute_bin(b.n) um, "
        "minute_bin(b.lo)+interval '1 minute' first_min_end, greatest(minute_bin(b.n),minute_bin(b.lo)+interval '1 minute') second_min_start FROM bound b")
    q = b.replace_once(q, 'SELECT lb AS bin FROM roll UNION SELECT ub AS bin FROM roll',
        'SELECT lm AS bin FROM roll UNION SELECT um AS bin FROM roll')
    q = b.replace_once(q, "sent_at<h.bin+interval '1 hour'", "sent_at<h.bin+interval '1 minute'")
    # A unique PK lookup of the selected fact's operation. LIMIT 1 is equivalent
    # to the inner join on the enforced PK and prevents a whole-history hash scan.
    q = b.replace_once(q, 'JOIN op o ON o.id=t.op_id),',
        'JOIN LATERAL (SELECT account,story_id,capability,route_id,provider_id,model_id,purpose FROM op WHERE id=t.op_id LIMIT 1) o ON true),')
    q = q.replace('f.bin=b.lb', 'f.bin=b.lm').replace('f.bin=b.ub', 'f.bin=b.um')
    q = q.replace('f.sent_at<b.first_end', 'f.sent_at<b.first_min_end').replace('f.sent_at>=b.second_start', 'f.sent_at>=b.second_min_start')
    interior = 'SELECT b.rid,k.debit v FROM roll b JOIN pol_bucket k ON k.gen=b.gen AND k.bucket>b.lb AND k.bucket<b.ub'
    q = b.replace_once(q, interior, interior + '''
 UNION ALL SELECT b.rid,k.debit v FROM roll b JOIN pol_minute k ON k.gen=b.gen AND k.bucket>b.lm AND k.bucket<least(b.um,b.first_end)
 UNION ALL SELECT b.rid,k.debit v FROM roll b JOIN pol_minute k ON k.gen=b.gen AND k.bucket>=greatest(b.ub,b.first_end) AND k.bucket<b.um AND k.bucket>b.lm''')
    return q


MINUTE_DDL = '''
CREATE FUNCTION minute_bin(t timestamptz) RETURNS timestamptz LANGUAGE sql IMMUTABLE AS $$
 SELECT date_bin(interval '1 minute',t,'2000-01-01 00:00:00+00'::timestamptz)
$$;
CREATE TABLE pol_minute(gen bigint REFERENCES pol_projection(gen), bucket timestamptz NOT NULL,
 debit numeric NOT NULL CHECK(debit>=0), PRIMARY KEY(gen,bucket));
'''


def minute_build():
    # Reuse the grouped raw-fact reconstruction, no per-rule historical scan.
    q = ''
    for kind, on in a.SCOPES:
        if kind == 'story':
            continue
        q += f"INSERT INTO pol_minute SELECT m.gen,minute_bin(f.sent_at),sum(f.v) FROM m JOIN sf f ON {on} AND {a.SEL} WHERE m.scope_kind='{kind}' AND m.kind='rolling' GROUP BY 1,2;\n"
    return b.replace_once(a.INIT_SQL, 'DROP TABLE m,opf,sf;', q+'DROP TABLE m,opf,sf;')


def variant_functions():
    bf = b.replace_once(h.budget_function(), 'CREATE FUNCTION budget(', 'CREATE FUNCTION budget_minute(')
    bf = b.replace_once(bf, h.budget_query(), candidate(h.budget_query()))
    hs = b.replace_once(h.HOT_SQL, 'CREATE FUNCTION hot_step(', 'CREATE FUNCTION hot_step_minute(')
    assert hs.count('budget(')==2
    hs = hs.replace('budget(', 'budget_minute(')
    write = 'ON CONFLICT(gen,bucket) DO UPDATE SET debit=pol_bucket.debit+excluded.debit;'
    hs = b.replace_once(hs, write, write + '''
   INSERT INTO pol_minute SELECT r.gen,minute_bin(stamp),ceil(amt*1000000)
   FROM scoped_rules(p_acct) r WHERE r.kind='rolling' AND dims @> r.selector
   ON CONFLICT(gen,bucket) DO UPDATE SET debit=pol_minute.debit+excluded.debit;''')
    return h.budget_function()+h.HOT_SQL+bf+hs


def inventory():
    # A deliberately local budget query: 10k distinct fact payers, only the
    # platform and payer 1 have policy rows here. Not a global-resume test.
    q = a.profile_inventory(1,20)
    q = b.replace_once(q, " UNION ALL SELECT 'story',g FROM generate_series(1,100) g UNION ALL SELECT 'story',100000", '')
    return q+'''
UPDATE pol_rule SET selector=CASE rule_key WHEN 'r2' THEN '{"purpose":"story"}'::jsonb WHEN 'r5' THEN '{"purpose":"support"}'::jsonb ELSE '{}'::jsonb END;
-- Same-minute interval plus multi-hour and long windows; fixture definitions only.
UPDATE pol_rule SET duration_seconds=15 WHERE scope_kind='account' AND rule_key='r7';
'''


def dense(count):
    # Fixed sampled time across all three profiles; boundary controls are fixture facts.
    return f'''
INSERT INTO op(id,account,cap,open,purpose) SELECT 4000000+i,1+(i-1)%10000,100000,false,CASE WHEN i%2=1 THEN 'story' ELSE 'support' END FROM generate_series(1,{count}) i;
INSERT INTO att(id,op_id,state,bound,actual,sent_at) SELECT 4000000+i,4000000+i,'settled',40000,0.02500001,
 {NOW}-(1+i%3600)*interval '1 second' FROM generate_series(1,{count}) i;
INSERT INTO op(id,account,cap,open,purpose) SELECT 6000000+i,1,100000,false,'story' FROM generate_series(1,8) i;
INSERT INTO att(id,op_id,state,bound,actual,sent_at)
 SELECT 6000000+i,6000000+i,'settled',40000,0.00000101,{NOW}+dt
 FROM (VALUES (1,interval '-15 seconds -1 microsecond'),(2,interval '-15 seconds'),(3,interval '-15 seconds +1 microsecond'),
 (4,interval '-1 microsecond'),(5,interval '0 seconds'),(6,interval '1 microsecond'),
 (7,interval '-24 hours'),(8,interval '-24 hours +1 microsecond')) x(i,dt);
'''


def budget_literal(q):
    for k,v in {'p_acct':'1','p_oid':'9000000','p_purpose':"'story'",'p_need':'300000','p_opening':'100000','p_now':NOW}.items():
        q = re.sub(r'\b'+k+r'\b',v,q)
    return q


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--image',default='postgres:18.7-trixie')
    ap.add_argument('--out',type=Path,default=Path.cwd())
    args=ap.parse_args()
    suffix=uuid.uuid4().hex[:12]
    image=run(['docker','image','inspect','--format','{{.Id}}',args.image]).stdout.strip()
    assert image=='sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328',image
    receipt={'experiment':'usg-e2-08b-rolling-edge','image':image,'parent_sha256':PARENT,'specimen_sha256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),'sampled_at':STAMP,'profiles':{},'completed':False}
    out=args.out/f'usg-e2-rolling-edge-{suffix}.json'
    cid=None; session=None
    def interrupted(sig,frame): raise SystemExit(128+sig)
    signal.signal(signal.SIGTERM,interrupted)
    def sql(db,q,*extra,timeout=150):
        return run(['docker','exec','-i',cid,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',db,*extra],data=q,timeout=timeout).stdout.strip()
    def audit(db,now):
        q=f"SET statement_timeout='120s'; CREATE TEMP TABLE x AS {h.raw_oracle(now)};\n"
        base=h.edge_query(now)
        for v in VARIANTS:
            c=base if v=='hour' else candidate(base)
            q+=f'''CREATE TEMP TABLE c AS {c} SELECT rid,held,settled,headroom FROM rules;
SELECT json_build_object('variant','{v}','rows',(SELECT count(*) FROM c),'distinct',(SELECT count(DISTINCT rid) FROM c),'oracle_rows',(SELECT count(*) FROM x),'mismatches',(SELECT count(*) FROM c FULL JOIN x USING(rid) WHERE c.rid IS NULL OR x.rid IS NULL OR (c.held,c.settled,c.headroom) IS DISTINCT FROM (x.held,x.settled,x.headroom)));
DROP TABLE c;'''
        rows=[json.loads(l) for l in sql(db,q,timeout=240).splitlines() if l.startswith('{')]
        assert len(rows)==2 and all(r['rows']==r['distinct']==r['oracle_rows']==40 and r['mismatches']==0 for r in rows),rows
        return rows
    def timing(q,end='COMMIT',expected='t'):
        lines=session.do(f"BEGIN;\n\\timing on\n{a.LOCK}\n{q};\n{end};\n\\timing off",timeout=60)
        times=[float(re.match(r'Time: ([0-9.]+) ms',l).group(1)) for l in lines if l.startswith('Time:')]
        assert len(times)==3 and expected in lines,lines
        return {'wait_ms':times[0],'statement_ms':times[1],'end_ms':times[2],'end':end}
    try:
        cid=run(['docker','run','--pull=never','--detach','--rm','--name','usg-e2-spec-'+suffix,'--label','offscreen.specimen=usg-e2-'+suffix,'--network','none','--cpus','2','--memory','768m','--pids-limit','128','--shm-size','128m','-e','POSTGRES_PASSWORD='+secrets.token_urlsafe(24),image],timeout=30).stdout.strip()
        assert len(cid)==64
        for _ in range(60):
            if run(['docker','exec',cid,'pg_isready','-h','127.0.0.1','-U','postgres'],timeout=5,check=False).returncode==0:break
            time.sleep(1)
        else: raise RuntimeError('PG readiness timeout')
        receipt['version']=sql('postgres','SELECT version();')
        receipt['limits']=json.loads(run(['docker','inspect','--format','{"network":"{{.HostConfig.NetworkMode}}","nano_cpus":{{.HostConfig.NanoCpus}},"memory":{{.HostConfig.Memory}},"pids":{{.HostConfig.PidsLimit}},"ports":{{json .HostConfig.PortBindings}}}',cid]).stdout)
        for history,recent in ((100000,10000),(1000000,10000),(1000000,100000)):
            db=f'p{history}_{recent}'
            rec=receipt['profiles'][db]={'history':history,'recent':recent,'completed':False}
            print('PROFILE',db,flush=True)
            sql('postgres',f'CREATE DATABASE {db};')
            sql(db,"SET statement_timeout='120s';\n"+h.schema(),'-v',f'n={history}','-v','accounts=10000',timeout=240)
            sql(db,dense(recent)+MINUTE_DDL+inventory(),timeout=120)
            start=time.monotonic()
            sql(db,"SET statement_timeout='120s';\n"+minute_build(),timeout=240)
            rec['grouped_build_both_s']=time.monotonic()-start
            sql(db,variant_functions()+'\nVACUUM ANALYZE;',timeout=120)
            rec['inventory']=json.loads(sql(db,"SELECT json_build_object('ops',(SELECT count(*) FROM op),'rules',(SELECT count(*) FROM pol_rule WHERE revision=2),'hour_and_fixed_rows',(SELECT count(*) FROM pol_bucket),'hour_and_fixed_bytes',pg_total_relation_size('pol_bucket'),'minute_rows',(SELECT count(*) FROM pol_minute),'minute_bytes',pg_total_relation_size('pol_minute'));"))
            rec['oracle_before']=audit(db,NOW)
            if history==100000:
                rec['cross_minute_boundary']=audit(db,f"({NOW}+interval '40 seconds')")
            # Paired read-only timing at the exact same sample time on warm sessions.
            session=a.Session(cid,db)
            session.do("SET lock_timeout='1s'; SET statement_timeout='30s';")
            reads={'hour':f"SELECT budget(1,9000000,'story',300000,100000,{NOW})",'two_level':f"SELECT budget_minute(1,9000000,'story',300000,100000,{NOW})"}
            rec['warmup']={v:timing(reads[v]) for v in VARIANTS}
            rec['reads']={v:[] for v in VARIANTS}
            for i in range(5):
                for v in VARIANTS[i%2:]+VARIANTS[:i%2]:rec['reads'][v].append(timing(reads[v]))
            rec['plans']={v:sql(db,f"BEGIN; {a.LOCK} EXPLAIN (ANALYZE,BUFFERS) {budget_literal(h.budget_query() if v=='hour' else candidate(h.budget_query()))}; ROLLBACK;",timeout=60) for v in VARIANTS}
            # Negative/zero controls on same-minute rolling rule. Limit is computed
            # from raw facts, not candidate output; roll back the temporary change.
            rec['controls']={}
            for delta,expected in [(0,'t'),(-1,'f')]:
                q=f"BEGIN; {a.LOCK} UPDATE pol_rule r SET limit_microusd=r.limit_microusd-x.headroom+{400000+delta} FROM ({h.raw_oracle(NOW)}) x WHERE r.rid=x.rid AND r.scope_kind='account' AND r.rule_key='r7' AND r.revision=2; {reads['two_level']}; ROLLBACK;"
                # r7 has empty selector and matches both requested purposes.
                value=sql(db,q,timeout=120).splitlines()[-1];rec['controls'][str(delta)]=value;assert value==expected,value
            # Create an ordinary synthetic operation and attempt, then set the
            # original dispatch timestamp to a known historical fixture point.
            # No real operation timestamp mutation is authorized by this test.
            oid=9000000
            for step,phase in ((0,'T0'),(1,'T1'),(1,'T2'),(1,'early')):timing(f"SELECT hot_step({oid},1,{step},'{phase}',false)")
            session.do(f"BEGIN; {a.LOCK} UPDATE att SET sent_at={NOW}-interval '90 seconds' WHERE id={oid*10+1}; COMMIT;")
            bs={'hour':f"SELECT hot_step({oid},1,1,'B',true)",'two_level':f"SELECT hot_step_minute({oid},1,1,'B',true)"}
            # Same pre-state for every sample; rollback timings are not commit costs.
            rec['B_warmup']={v:timing(bs[v],end='ROLLBACK') for v in VARIANTS}
            rec['B_rollback']={v:[] for v in VARIANTS}
            for i in range(5):
                for v in VARIANTS[i%2:]+VARIANTS[:i%2]:rec['B_rollback'][v].append(timing(bs[v],end='ROLLBACK'))
            rec['B_committed']=timing(bs['two_level'])
            session.close();session=None
            rec['oracle_after']=audit(db,NOW)
            rec['custody']=json.loads(sql(db,f"SELECT json_build_object('open',(SELECT open FROM op WHERE id={oid}),'state',(SELECT state FROM att WHERE id={oid*10+1}),'debit',(SELECT debit FROM op_totals({oid})),'held',(SELECT held FROM op_totals({oid})));"))
            assert rec['custody']=={'open':False,'state':'settled','debit':25001,'held':0},rec['custody']
            rec['completed']=True
            sql('postgres',f'DROP DATABASE {db};')
        receipt['completed']=True
    except BaseException as e:
        receipt['error']=repr(e)[:4000];raise
    finally:
        if session is not None:session.close()
        if cid is not None and len(cid)==64:
            result=run(['docker','rm','-f','-v',cid],timeout=60,check=False)
            receipt['cleanup']={'returncode':result.returncode,'stderr':result.stderr}
        out.write_text(json.dumps(receipt,indent=1)+'\n',encoding='utf-8')
        print('Receipt:',out,flush=True)


if __name__=='__main__':main()
