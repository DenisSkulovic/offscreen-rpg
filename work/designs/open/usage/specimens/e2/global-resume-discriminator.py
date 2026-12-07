#!/usr/bin/env python3
"""USG-D01 E2 discriminator 07: global protected resume. Scratch derivative.
Loads SCHEMA and run() from the frozen parent policy-discriminator.py beside this file.
Synthetic SQL only: not product schema, publication, ACL or administration qualification.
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
BIG = 10**15

# Only data change to the parent: account cardinality is a variable (parent: 1000).
assert parent.SCHEMA.count('1 + i % 1000') == 1
BASE_SQL = parent.SCHEMA.replace('1 + i % 1000', '1 + i % :accounts') + r'''
ALTER TABLE op
 ADD COLUMN story_id int GENERATED ALWAYS AS (1+(account-1)%100) STORED,
 ADD COLUMN capability text GENERATED ALWAYS AS (CASE WHEN id%2=1 THEN 'text' ELSE 'image' END) STORED,
 ADD COLUMN route_id text GENERATED ALWAYS AS ('route-'||(id%3)::text) STORED,
 ADD COLUMN provider_id text GENERATED ALWAYS AS ('provider-'||(account%2)::text) STORED,
 ADD COLUMN model_id text GENERATED ALWAYS AS ('model-'||(id%5)::text) STORED,
 ADD COLUMN purpose text GENERATED ALWAYS AS (CASE WHEN account%2=1 THEN 'story' ELSE 'support' END) STORED;
CREATE INDEX op_story ON op(story_id);
CREATE TABLE pol_scope_rev(scope_kind text, scope_key int, revision int, PRIMARY KEY(scope_kind,scope_key,revision));
CREATE TABLE pol_rule(rid bigint PRIMARY KEY, scope_kind text NOT NULL, scope_key int NOT NULL, revision int NOT NULL,
 rule_key text NOT NULL, limit_microusd numeric NOT NULL, selector jsonb NOT NULL, kind text NOT NULL,
 duration_seconds int, anchor timestamptz, gen bigint NOT NULL,
 UNIQUE(scope_kind,scope_key,revision,rule_key),
 FOREIGN KEY(scope_kind,scope_key,revision) REFERENCES pol_scope_rev);
CREATE TABLE pol_projection(gen bigint PRIMARY KEY, scope_kind text NOT NULL, scope_key int NOT NULL, rule_key text NOT NULL,
 selector jsonb NOT NULL, kind text NOT NULL, duration_seconds int, anchor timestamptz, held numeric CHECK(held>=0));
CREATE TABLE pol_bucket(gen bigint REFERENCES pol_projection(gen), bucket timestamptz, debit numeric NOT NULL CHECK(debit>=0),
 PRIMARY KEY(gen,bucket));
CREATE TABLE lane(id int PRIMARY KEY, revision bigint NOT NULL, mode text NOT NULL);
INSERT INTO lane VALUES(1,1,'stopped');
CREATE TABLE lane_action(command_id text PRIMARY KEY, result_revision bigint NOT NULL);
-- Fixture writer: authoritative parent transition plus same-transaction projection deltas.
CREATE FUNCTION pol_transition(p_id bigint,acct int,action text,amount numeric DEFAULT NULL) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE before_h numeric; after_h numeric; o op%ROWTYPE; stamp timestamptz; dims jsonb;
BEGIN
 SELECT coalesce((SELECT held FROM op_totals(p_id)),0) INTO before_h;
 IF NOT transition(p_id,acct,action,amount) THEN RETURN false; END IF;
 SELECT held INTO STRICT after_h FROM op_totals(p_id);
 SELECT * INTO STRICT o FROM op WHERE id=p_id;
 dims:=jsonb_build_object('capability',o.capability,'routeId',o.route_id,'providerId',o.provider_id,'modelId',o.model_id,'purpose',o.purpose);
 UPDATE pol_projection p SET held=held+after_h-before_h WHERE dims @> p.selector AND
  (p.scope_kind='platform' OR p.scope_kind='account' AND p.scope_key=o.account OR p.scope_kind='story' AND p.scope_key=o.story_id);
 IF action='settle' THEN
  SELECT sent_at INTO STRICT stamp FROM att WHERE id=p_id;
  INSERT INTO pol_bucket SELECT p.gen,
    CASE p.kind WHEN 'lifetime' THEN '-infinity'::timestamptz
     WHEN 'local_day' THEN date_trunc('day',stamp AT TIME ZONE 'Europe/Vilnius') AT TIME ZONE 'Europe/Vilnius'
     WHEN 'anchored_duration' THEN date_bin(make_interval(secs=>p.duration_seconds),stamp,p.anchor)
     ELSE hour_bin(stamp) END, ceil(amount*1000000)
   FROM pol_projection p WHERE dims @> p.selector AND
    (p.scope_kind='platform' OR p.scope_kind='account' AND p.scope_key=o.account OR p.scope_kind='story' AND p.scope_key=o.story_id)
  ON CONFLICT(gen,bucket) DO UPDATE SET debit=pol_bucket.debit+excluded.debit;
 END IF;
 RETURN true;
END $$;
'''

# Grouped (not per-rule) projection initialization for rules in pol_rule at revision 2.
INIT_SQL = r'''
INSERT INTO pol_projection SELECT gen,scope_kind,scope_key,rule_key,selector,kind,duration_seconds,anchor,0 FROM pol_rule WHERE revision=2;
CREATE TEMP TABLE m AS SELECT rid,gen,scope_kind,scope_key,kind,duration_seconds,anchor,
 selector->>'capability' c,selector->>'routeId' ro,selector->>'providerId' pr,selector->>'modelId' mo,selector->>'purpose' pu FROM pol_rule WHERE revision=2;
CREATE TEMP TABLE opf AS SELECT o.id,o.account,o.story_id,o.capability,o.route_id,o.provider_id,o.model_id,o.purpose,t.held h
 FROM op o CROSS JOIN LATERAL op_totals(o.id) t WHERE (o.open OR EXISTS(SELECT 1 FROM att a WHERE a.op_id=o.id AND a.state IN ('reserved','dispatch_committed','uncertain'))) AND t.held>0;
CREATE TEMP TABLE sf AS SELECT o.account,o.story_id,o.capability,o.route_id,o.provider_id,o.model_id,o.purpose,a.sent_at,ceil(a.actual*1000000) v
 FROM att a JOIN op o ON o.id=a.op_id WHERE a.state='settled';
CREATE INDEX ON sf(account); CREATE INDEX ON sf(story_id); ANALYZE m; ANALYZE opf; ANALYZE sf;
'''
SEL = ("(m.c IS NULL OR f.capability=m.c) AND (m.ro IS NULL OR f.route_id=m.ro) AND (m.pr IS NULL OR f.provider_id=m.pr) "
       "AND (m.mo IS NULL OR f.model_id=m.mo) AND (m.pu IS NULL OR f.purpose=m.pu)")
SCOPES = (('platform', 'true'), ('account', 'f.account=m.scope_key'), ('story', 'f.story_id=m.scope_key'))
BUCKET = ("CASE m.kind WHEN 'lifetime' THEN '-infinity'::timestamptz "
          "WHEN 'local_day' THEN date_trunc('day',f.sent_at AT TIME ZONE 'Europe/Vilnius') AT TIME ZONE 'Europe/Vilnius' "
          "WHEN 'anchored_duration' THEN date_bin(make_interval(secs=>m.duration_seconds),f.sent_at,m.anchor) ELSE hour_bin(f.sent_at) END")
for kind, on in SCOPES:
    INIT_SQL += f"""UPDATE pol_projection p SET held=q.h FROM (SELECT m.gen,sum(f.h) h FROM m JOIN opf f ON {on} AND {SEL}
 WHERE m.scope_kind='{kind}' GROUP BY m.gen) q WHERE p.gen=q.gen;
INSERT INTO pol_bucket SELECT m.gen,{BUCKET},sum(f.v) FROM m JOIN sf f ON {on} AND {SEL} WHERE m.scope_kind='{kind}' GROUP BY 1,2;
"""
INIT_SQL += 'DROP TABLE m,opf,sf;\n'


def candidate(now):
    """The fixed candidate, as CTEs ending in `rules` and `verdict`."""
    sel = ("(b.c IS NULL OR o.capability=b.c) AND (b.ro IS NULL OR o.route_id=b.ro) AND (b.pr IS NULL OR o.provider_id=b.pr) "
           "AND (b.mo IS NULL OR o.model_id=b.mo) AND (b.pu IS NULL OR o.purpose=b.pu)")
    edges = ("a.state='settled' AND a.sent_at>b.lo AND a.sent_at<=b.n AND a.sent_at<b.first_end",
             "a.state='settled' AND a.sent_at>b.lo AND a.sent_at<=b.n AND a.sent_at>=b.second_start")
    raw = []
    for edge in edges:
        raw.append(f"SELECT b.rid,ceil(a.actual*1000000) v FROM roll b JOIN att a ON {edge} JOIN op o ON o.id=a.op_id AND {sel} WHERE b.scope_kind='platform'")
        for kind, col in (('account', 'account'), ('story', 'story_id')):
            raw.append(f"SELECT b.rid,ceil(a.actual*1000000) v FROM roll b JOIN op o ON o.{col}=b.scope_key AND {sel} "
                       f"JOIN att a ON a.op_id=o.id AND {edge} WHERE b.scope_kind='{kind}'")
    raw_sql = '\n UNION ALL '.join(raw)
    return f"""WITH s AS MATERIALIZED (SELECT {now} AS n),
latest AS (SELECT scope_kind,scope_key,max(revision) AS revision FROM pol_scope_rev GROUP BY 1,2),
eff AS MATERIALIZED (SELECT r.* FROM latest l JOIN pol_rule r USING(scope_kind,scope_key,revision)),
bound AS MATERIALIZED (
 SELECT e.rid,e.scope_kind,e.scope_key,e.rule_key,e.limit_microusd,e.gen,e.kind,p.held,s.n,
  CASE WHEN p.gen IS NULL THEN 'missing'
   WHEN (p.scope_kind,p.scope_key,p.rule_key,p.selector,p.kind) IS DISTINCT FROM (e.scope_kind,e.scope_key,e.rule_key,e.selector,e.kind)
     OR p.duration_seconds IS DISTINCT FROM e.duration_seconds OR p.anchor IS DISTINCT FROM e.anchor THEN 'incompatible'
   WHEN p.held IS NULL THEN 'uninitialized' ELSE 'ok' END AS binding,
  CASE e.kind WHEN 'lifetime' THEN '-infinity'::timestamptz
   WHEN 'local_day' THEN date_trunc('day',s.n AT TIME ZONE 'Europe/Vilnius') AT TIME ZONE 'Europe/Vilnius'
   WHEN 'anchored_duration' THEN date_bin(make_interval(secs=>e.duration_seconds),s.n,e.anchor) END AS fixed_bucket,
  CASE WHEN e.kind='rolling' THEN s.n-make_interval(secs=>e.duration_seconds) END AS lo,
  e.selector->>'capability' c,e.selector->>'routeId' ro,e.selector->>'providerId' pr,e.selector->>'modelId' mo,e.selector->>'purpose' pu
 FROM eff e CROSS JOIN s LEFT JOIN pol_projection p ON p.gen=e.gen),
roll AS MATERIALIZED (SELECT b.*,hour_bin(b.lo) lb,hour_bin(b.n) ub,hour_bin(b.lo)+interval '1 hour' first_end,
 greatest(hour_bin(b.n),hour_bin(b.lo)+interval '1 hour') second_start FROM bound b WHERE b.kind='rolling' AND b.binding='ok'),
contrib AS (
 SELECT b.rid,k.debit v FROM bound b JOIN pol_bucket k ON k.gen=b.gen AND k.bucket=b.fixed_bucket WHERE b.binding='ok' AND b.kind<>'rolling'
 UNION ALL SELECT b.rid,k.debit v FROM roll b JOIN pol_bucket k ON k.gen=b.gen AND k.bucket>b.lb AND k.bucket<b.ub
 UNION ALL {raw_sql}),
debit AS (SELECT rid,sum(v) v FROM contrib GROUP BY rid),
rules AS (SELECT b.rid,b.binding,
 CASE WHEN b.binding='ok' THEN b.held END AS held,
 CASE WHEN b.binding='ok' THEN coalesce(d.v,0) END AS settled,
 CASE WHEN b.binding='ok' THEN b.limit_microusd-b.held-coalesce(d.v,0) END AS headroom
 FROM bound b LEFT JOIN debit d USING(rid)),
platform AS (SELECT coalesce(bool_or(kind='lifetime' AND selector='{{}}'),false) AND coalesce(bool_or(kind='local_day' AND selector='{{}}'),false) AS complete
 FROM eff WHERE scope_kind='platform'),
verdict AS (SELECT (SELECT n FROM s) AS sampled_at,count(*) AS rules,
 count(*) FILTER(WHERE binding='missing') AS missing,count(*) FILTER(WHERE binding='uninitialized') AS uninitialized,
 count(*) FILTER(WHERE binding='incompatible') AS incompatible,count(*) FILTER(WHERE headroom<0) AS negative,
 min(headroom) AS min_headroom,(SELECT complete FROM platform) AS platform_complete,
 count(*) FILTER(WHERE binding<>'ok')=0 AND count(*) FILTER(WHERE headroom<0)=0 AND (SELECT complete FROM platform) AS permitted FROM rules)"""


def evaluation(now):
    return candidate(now) + '\nSELECT row_to_json(verdict) FROM verdict'


def resume(now, command, expected):
    return candidate(now) + f""",
moved AS (UPDATE lane SET revision=lane.revision+1,mode='synthetic_only' FROM verdict v WHERE v.permitted AND lane.id=1 AND lane.revision={expected} RETURNING lane.revision),
act AS (INSERT INTO lane_action SELECT '{command}',revision FROM moved RETURNING 1)
SELECT row_to_json(x) FROM (SELECT v.*,(SELECT count(*) FROM moved) AS applied,(SELECT count(*) FROM act) AS actions,transaction_timestamp() AS tx_started FROM verdict v) x"""


def oracle(now):
    """Independent raw-fact oracle: parent's JSON matching, direct timestamp predicates, own latest-revision selection."""
    window = ("CASE r.kind WHEN 'lifetime' THEN true "
              f"WHEN 'local_day' THEN (f.sent_at AT TIME ZONE 'Europe/Vilnius')::date=(({now}) AT TIME ZONE 'Europe/Vilnius')::date "
              f"WHEN 'anchored_duration' THEN floor((extract(epoch FROM f.sent_at)-extract(epoch FROM r.anchor))/r.duration_seconds)=floor((extract(epoch FROM ({now}))-extract(epoch FROM r.anchor))/r.duration_seconds) "
              f"ELSE f.sent_at>({now})-make_interval(secs=>r.duration_seconds) AND f.sent_at<=({now}) END")
    held, settled = [], []
    for kind, on in (('platform', 'true'), ('account', 'f.account=r.scope_key'), ('story', 'f.story=r.scope_key')):
        held.append(f"SELECT r.rid,sum(f.h) v FROM r JOIN oh f ON {on} AND f.dims @> r.selector WHERE r.scope_kind='{kind}' GROUP BY r.rid")
        settled.append(f"SELECT r.rid,sum(f.amt) v FROM r JOIN f ON {on} AND f.dims @> r.selector WHERE r.scope_kind='{kind}' AND f.state='settled' AND {window} GROUP BY r.rid")
    return f"""WITH r AS MATERIALIZED (SELECT x.* FROM pol_rule x WHERE x.revision=(SELECT max(h.revision) FROM pol_scope_rev h WHERE h.scope_kind=x.scope_kind AND h.scope_key=x.scope_key)),
f AS MATERIALIZED (SELECT o.id oid,o.account,1+(o.account-1)%100 story,o.cap,o.open,a.state,a.bound,a.sent_at,ceil(a.actual*1000000) amt,
 jsonb_build_object('capability',CASE WHEN o.id%2=1 THEN 'text' ELSE 'image' END,'routeId','route-'||(o.id%3),'providerId','provider-'||(o.account%2),
 'modelId','model-'||(o.id%5),'purpose',CASE WHEN o.account%2=1 THEN 'story' ELSE 'support' END) dims FROM op o LEFT JOIN att a ON a.op_id=o.id),
oh AS MATERIALIZED (SELECT account,story,dims,p+CASE WHEN open THEN greatest(0,cap-s-p) ELSE 0 END h FROM (
 SELECT oid,account,story,dims,cap,open,coalesce(sum(amt) FILTER(WHERE state='settled'),0) s,
 coalesce(sum(bound) FILTER(WHERE state IN ('reserved','dispatch_committed','uncertain')),0) p FROM f GROUP BY oid,account,story,dims,cap,open) q
 WHERE p>0 OR open AND cap-s-p>0),
held AS ({' UNION ALL '.join(held)}),
settled AS ({' UNION ALL '.join(settled)})
SELECT r.rid,coalesce(h.v,0) AS held,coalesce(s.v,0) AS settled,r.limit_microusd-coalesce(h.v,0)-coalesce(s.v,0) AS headroom
FROM r LEFT JOIN held h USING(rid) LEFT JOIN settled s USING(rid)"""


def comparison(now):
    return f"""SET statement_timeout='120s';
CREATE TEMP TABLE c AS {candidate(now)} SELECT rid,held,settled,headroom FROM rules;
CREATE TEMP TABLE x AS {oracle(now)};
SELECT json_build_object('candidate_rows',(SELECT count(*) FROM c),'candidate_distinct',(SELECT count(DISTINCT rid) FROM c),
 'oracle_rows',(SELECT count(*) FROM x),'mismatches',(SELECT count(*) FROM c FULL JOIN x USING(rid)
 WHERE c.rid IS NULL OR x.rid IS NULL OR c.held IS DISTINCT FROM x.held OR c.settled IS DISTINCT FROM x.settled OR c.headroom IS DISTINCT FROM x.headroom),
 'nonzero_settled',(SELECT count(*) FROM x WHERE settled>0),'nonzero_held',(SELECT count(*) FROM x WHERE held>0));"""


# Rule templates: (kind, duration, anchor, selector). First four are the 4-rule profile.
ANCHOR = '2026-03-29 00:15:00+00'
FIVE = {'capability': 'text', 'routeId': 'route-2', 'providerId': 'provider-1', 'modelId': 'model-1', 'purpose': 'story'}
TEMPLATES = [
    ('lifetime', None, None, {}), ('local_day', None, None, {}), ('anchored_duration', 5400, ANCHOR, {'purpose': 'story'}), ('rolling', 86400, None, {}),
    ('lifetime', None, None, {'capability': 'text'}), ('local_day', None, None, {'purpose': 'support'}), ('anchored_duration', 86400, ANCHOR, {}), ('rolling', 900, None, {'providerId': 'provider-1'}),
    ('lifetime', None, None, {'routeId': 'route-1'}), ('local_day', None, None, {'modelId': 'model-2'}), ('anchored_duration', 3600, ANCHOR, {'capability': 'image'}), ('rolling', 7200, None, {'purpose': 'story'}),
    ('lifetime', None, None, FIVE), ('local_day', None, None, {'providerId': 'provider-0'}), ('anchored_duration', 604800, ANCHOR, {'routeId': 'route-0'}), ('rolling', 604800, None, {}),
    ('lifetime', None, None, {'purpose': 'story'}), ('local_day', None, None, {'capability': 'text'}), ('anchored_duration', 1800, ANCHOR, {}), ('rolling', 2592000, None, {'capability': 'text'}),
]


def lit(value):
    return 'NULL' if value is None else "'" + str(value) + "'"


def template_values():
    return ','.join(f"({i},{lit(k)},{d or 'NULL'}::int,{lit(a)}::timestamptz,'{json.dumps(s)}'::jsonb)" for i, (k, d, a, s) in enumerate(TEMPLATES))


def profile_inventory(accounts, per_scope):
    """Scopes: platform, every account, 100 stories, one explicit empty story. Current revision 2; older revision 1."""
    return f"""INSERT INTO pol_scope_rev SELECT k,i,v FROM (
 SELECT 'platform' k,0 i UNION ALL SELECT 'account',g FROM generate_series(1,{accounts}) g
 UNION ALL SELECT 'story',g FROM generate_series(1,100) g UNION ALL SELECT 'story',100000) s CROSS JOIN generate_series(1,2) v;
INSERT INTO pol_rule SELECT row_number() OVER (),h.scope_kind,h.scope_key,2,'r'||t.i,{BIG},t.selector,t.kind,t.dur,t.anchor,row_number() OVER ()
 FROM pol_scope_rev h CROSS JOIN (VALUES {template_values()}) t(i,kind,dur,anchor,selector)
 WHERE h.revision=2 AND h.scope_key<>100000 AND t.i<{per_scope};
-- Older revision with a zero limit on every tenth scope: must be ignored.
INSERT INTO pol_rule SELECT 10000000+rid,scope_kind,scope_key,1,rule_key,0,selector,kind,duration_seconds,anchor,gen FROM pol_rule WHERE revision=2 AND scope_key%10=0;
"""


def correct_inventory():
    scopes = {('platform', 0): [0, 1, 2, 3, 6, 7, 11, 19], ('account', 1): [0, 7, 12], ('account', 500): [0, 1, 3],
              ('account', 777): [0, 3], ('story', 1): [5, 12, 17], ('story', 7): [2, 15, 19], ('story', 100000): []}
    out, rid = [], 0
    for (kind, key), rules in scopes.items():
        out.append(f"INSERT INTO pol_scope_rev VALUES('{kind}',{key},2);")
        for i in rules:
            rid += 1
            k, d, a, s = TEMPLATES[i]
            if kind == 'platform' and i == 11:
                s = {'purpose': 'story'}
            out.append(f"INSERT INTO pol_rule VALUES({rid},'{kind}',{key},2,'r{i}',{BIG},'{json.dumps(s)}',{lit(k)},{d or 'NULL'},{lit(a)},{rid});")
    return '\n'.join(out)


class Session:
    """One persistent psql backend with bounded waits."""
    def __init__(self, cid, db):
        self.p = subprocess.Popen(['docker', 'exec', '-i', cid, 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', db],
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, bufsize=1)
        self.q = queue.Queue()
        self.n = 0
        threading.Thread(target=self._read, daemon=True).start()
        self.do("SET statement_timeout='30s'; SET lock_timeout='20s'; SET idle_in_transaction_session_timeout='60s';")

    def _read(self):
        for line in self.p.stdout:
            self.q.put(line.rstrip('\n'))
        self.q.put(None)

    def send(self, sql):
        self.n += 1
        mark = f'__done_{self.n}__'
        self.p.stdin.write(sql + f"\nSELECT '{mark}';\n")
        self.p.stdin.flush()
        return mark

    def wait(self, mark, timeout=60):
        out, deadline = [], time.monotonic() + timeout
        while True:
            line = self.q.get(timeout=max(0.1, deadline - time.monotonic()))
            if line is None:
                raise RuntimeError('session ended: ' + self.p.stderr.read()[-2000:])
            if line == mark:
                return out
            if line:
                out.append(line)

    def do(self, sql, timeout=60):
        return self.wait(self.send(sql), timeout)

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
    ap.add_argument('--out', type=pathlib.Path, default=pathlib.Path.cwd())
    args = ap.parse_args()
    suffix = uuid.uuid4().hex[:12]
    image = run(['docker', 'image', 'inspect', '--format', '{{.Id}}', args.image]).stdout.strip()
    receipt = {'experiment': 'usg-e2-07-global-resume', 'image': image, 'rows': args.rows, 'parent_sha256': PARENT_SHA,
               'specimen_sha256': hashlib.sha256(pathlib.Path(__file__).read_bytes()).hexdigest(), 'checks': {}, 'comparisons': {}, 'transactions': {}, 'profiles': {}}
    out = args.out / f'usg-e2-resume-receipt-{suffix}.json'
    cid, sessions = None, []

    def inside(*cmd, data=None, timeout=150, check=True):
        return run(['docker', 'exec', '-i', cid, *cmd], data=data, timeout=timeout, check=check)

    def psql(db, query, *extra, stop='1', check=True, timeout=150):
        return inside('psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=' + stop, '-U', 'postgres', '-d', db, *extra, data=query, timeout=timeout, check=check)

    def sql(db, query, *extra, timeout=150):
        return psql(db, query, *extra, timeout=timeout).stdout.strip()

    def check(label, actual, expected):
        receipt['checks'][label] = actual
        print(label, actual, flush=True)
        if actual != expected:
            raise RuntimeError(f'{label}: {actual!r} != {expected!r}')

    def session(db):
        s = Session(cid, db)
        sessions.append(s)
        return s

    def at(stamp):
        return f"'{stamp}'::timestamptz"

    def verdict(db, now, mutate=''):
        """Evaluate under the finance lock; scratch mutation is always rolled back."""
        lines = sql(db, f"SET statement_timeout='30s'; BEGIN; {LOCK} {mutate} {evaluation(at(now))}; ROLLBACK;").splitlines()
        return json.loads([x for x in lines if x.startswith('{')][-1])

    def expect(label, v, **want):
        receipt['checks'][label] = {k: v[k] for k in ('rules', 'missing', 'uninitialized', 'incompatible', 'negative', 'min_headroom', 'platform_complete', 'permitted')}
        print(label, receipt['checks'][label], flush=True)
        bad = {k: (v[k], w) for k, w in want.items() if v[k] != w}
        if bad:
            raise RuntimeError(f'{label}: {bad}')

    def compare(db, label, now):
        c = json.loads(sql(db, comparison(at(now)), timeout=150).splitlines()[-1])
        receipt['comparisons'][label] = dict(c, now=now)
        print(label, c, flush=True)
        if c['mismatches'] or not c['candidate_rows'] == c['candidate_distinct'] == c['oracle_rows']:
            raise RuntimeError(f'{label}: oracle disagreement {c}')

    def rid(db, kind, key, rule_key):
        return int(sql(db, f"SELECT rid FROM pol_rule WHERE scope_kind='{kind}' AND scope_key={key} AND rule_key='{rule_key}' AND revision=2;"))

    def amounts(db, r, now):
        row = sql(db, f"SET statement_timeout='120s'; SELECT held||','||settled FROM ({oracle(at(now))}) q WHERE rid={r};").splitlines()[-1]
        return tuple(int(x) for x in row.split(','))

    def rule_row(db, r, now, mutate=''):
        return sql(db, f"BEGIN; {LOCK} {mutate} {candidate(at(now))} SELECT held||','||settled||','||headroom FROM rules WHERE rid={r}; ROLLBACK;").splitlines()[-1]

    def build(db, accounts, inventory):
        t0 = time.monotonic()
        sql('postgres', f'CREATE DATABASE {db} TEMPLATE base{accounts};')
        sql(db, "SET statement_timeout='120s';\n" + inventory, timeout=300)
        sql(db, "SET statement_timeout='120s';\n" + INIT_SQL, timeout=600)
        sql(db, 'VACUUM ANALYZE;', timeout=300)
        return round(time.monotonic() - t0, 2)

    try:
        cid = run(['docker', 'run', '--pull=never', '--detach', '--rm', '--name', 'usg-e2-spec-' + suffix, '--label', 'offscreen.specimen=usg-e2-' + suffix,
                   '--network', 'none', '--cpus', '2', '--memory', '768m', '--pids-limit', '128', '--shm-size', '128m',
                   '-e', 'POSTGRES_PASSWORD=' + secrets.token_urlsafe(24), image], timeout=30).stdout.strip()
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
        receipt['settings'] = json.loads(sql('postgres', "SELECT json_object_agg(name,setting||coalesce(unit,'')) FROM pg_settings WHERE name IN ('shared_buffers','work_mem','jit','max_parallel_workers_per_gather','default_transaction_isolation');"))
        for accounts in (1000, 9900):
            sql('postgres', f'CREATE DATABASE base{accounts};')
            sql(f'base{accounts}', BASE_SQL, '-v', f'n={args.rows}', '-v', f'accounts={accounts}', timeout=600)

        # ---------- Correctness fixture ----------
        db = 'correct'
        receipt['correct_setup_seconds'] = build(db, 1000, correct_inventory())
        now = '2026-12-07 12:00:00+00'
        base = verdict(db, now)
        expect('healthy', base, permitted=True, negative=0, missing=0, uninitialized=0, incompatible=0, platform_complete=True)
        stamps = ['2026-03-28 21:59:59.999999+00', '2026-03-28 22:00:00+00', '2026-03-29 09:14:59.999999+00', '2026-03-29 09:15:00+00',
                  '2026-03-29 10:30:00+00', '2026-03-29 10:30:00.000001+00', '2026-03-29 10:44:59.999999+00', '2026-03-29 10:45:00+00', '2026-03-29 10:45:00.000001+00',
                  '2026-03-29 20:59:59.999999+00', '2026-03-29 21:00:00+00', '2026-10-24 20:59:59.999999+00', '2026-10-24 21:00:00+00', '2026-10-25 10:30:00+00',
                  '2026-10-25 21:59:59.999999+00', '2026-10-25 22:00:00+00', '2026-12-07 00:00:00+00', now, sql(db, 'SELECT clock_timestamp();')]
        for i, stamp in enumerate(stamps):
            compare(db, f'stamp{i:02d}', stamp)
        day, anchored, rolling2h, rolling900 = rid(db, 'platform', 0, 'r1'), rid(db, 'platform', 0, 'r2'), rid(db, 'platform', 0, 'r11'), rid(db, 'account', 1, 'r7')

        def settled_is(label, r, stamp, want):
            check(f'boundary.{label}@{stamp}', rule_row(db, r, stamp).split(',')[1], str(want))

        for stamp, want in (('2026-03-28 21:59:59.999999+00', 2), ('2026-03-28 22:00:00+00', 18), ('2026-03-29 20:59:59.999999+00', 18), ('2026-03-29 21:00:00+00', 2),
                            ('2026-10-24 20:59:59.999999+00', 2), ('2026-10-24 21:00:00+00', 4), ('2026-10-25 21:59:59.999999+00', 4), ('2026-10-25 22:00:00+00', 2)):
            settled_is('vilnius_day', day, stamp, want)
        for stamp, want in (('2026-03-29 09:14:59.999999+00', 4), ('2026-03-29 09:15:00+00', 8), ('2026-03-29 10:44:59.999999+00', 8), ('2026-03-29 10:45:00+00', 2), ('2026-03-29 10:45:00.000001+00', 2)):
            settled_is('anchored', anchored, stamp, want)
        for stamp, want in (('2026-03-29 10:30:00+00', 8), ('2026-03-29 10:30:00.000001+00', 8)):
            settled_is('rolling_multi_hour', rolling2h, stamp, want)
        settled_is('rolling_same_or_adjacent_hour', rolling900, '2026-03-29 10:30:00+00', 2)
        settled_is('rolling_same_hour', rolling900, '2026-03-29 10:29:59.999999+00', 2)

        # Parent's own per-rule functions as a second check of the oracle.
        for i, stamp in enumerate(('2026-03-29 10:30:00+00', '2026-10-25 10:30:00+00', '2026-12-07 00:00:00+00', now)):
            n = at(stamp)
            got = sql(db, f"""SET statement_timeout='120s'; CREATE TEMP TABLE x AS {oracle(n)};
              SELECT count(*)||':'||count(*) FILTER(WHERE x.held IS DISTINCT FROM held_facts(p) OR x.settled IS DISTINCT FROM rule_debit_facts(p,{n}))
              FROM x JOIN pol_rule r USING(rid) CROSS JOIN LATERAL (SELECT ROW(r.rid,r.scope_kind,r.scope_key,r.selector,r.kind,r.duration_seconds,r.anchor,NULL)::rule_projection AS p) q;""").splitlines()[-1]
            check(f'oracle_vs_parent_functions{i}', got, f"{base['rules']}:0")

        target = rid(db, 'account', 777, 'r0')
        held, settled = amounts(db, target, now)
        used = held + settled
        assert used > 0
        receipt['distant_rule'] = {'rid': target, 'held': held, 'settled': settled}
        expect('exact_zero_headroom', verdict(db, now, f'UPDATE pol_rule SET limit_microusd={used} WHERE rid={target};'), permitted=True, min_headroom=0, negative=0)
        expect('minus_one_distant_account', verdict(db, now, f'UPDATE pol_rule SET limit_microusd={used - 1} WHERE rid={target};'), permitted=False, min_headroom=-1, negative=1)
        story = rid(db, 'story', 7, 'r15')
        h, s = amounts(db, story, now)
        assert h + s > 0
        expect('distant_story_over_limit', verdict(db, now, f'UPDATE pol_rule SET limit_microusd={h + s - 1} WHERE rid={story};'), permitted=False, negative=1)
        expect('missing_projection', verdict(db, now, f'DELETE FROM pol_bucket WHERE gen={target}; DELETE FROM pol_projection WHERE gen={target};'), permitted=False, missing=1)
        expect('uninitialized_projection', verdict(db, now, f'UPDATE pol_projection SET held=NULL WHERE gen={target};'), permitted=False, uninitialized=1)
        other = rid(db, 'account', 500, 'r0')
        for label, mutation in (('binding_other_generation', f'UPDATE pol_rule SET gen={other} WHERE rid={target};'),
                                ('binding_scope', f'UPDATE pol_projection SET scope_key=778 WHERE gen={target};'),
                                ('binding_selector', f"UPDATE pol_projection SET selector='{{\"capability\":\"text\"}}' WHERE gen={target};"),
                                ('binding_window_kind', f"UPDATE pol_projection SET kind='local_day' WHERE gen={target};"),
                                ('binding_duration', f'UPDATE pol_projection SET duration_seconds=901 WHERE gen={rolling900};'),
                                ('binding_anchor', f"UPDATE pol_projection SET anchor=anchor+interval '1 second' WHERE gen={anchored};")):
            expect(label, verdict(db, now, mutation), permitted=False, incompatible=1)
        check('empty_story_snapshot', sql(db, "SELECT count(*)||':'||(SELECT count(*) FROM pol_rule WHERE scope_kind='story' AND scope_key=100000) FROM pol_scope_rev WHERE scope_kind='story' AND scope_key=100000;"), '1:0')
        expect('newer_empty_story_revision_valid', verdict(db, now, "INSERT INTO pol_scope_rev VALUES('story',7,3);"), permitted=True, rules=base['rules'] - 3)
        expect('platform_absent', verdict(db, now, "DELETE FROM pol_rule WHERE scope_kind='platform'; DELETE FROM pol_scope_rev WHERE scope_kind='platform';"), permitted=False, platform_complete=False)
        expect('platform_empty_revision', verdict(db, now, "INSERT INTO pol_scope_rev VALUES('platform',0,3);"), permitted=False, platform_complete=False)
        expect('platform_missing_local_day', verdict(db, now, f'DELETE FROM pol_rule WHERE rid={day};'), permitted=False, platform_complete=False)
        lifetime = rid(db, 'platform', 0, 'r0')
        expect('platform_missing_lifetime', verdict(db, now, f'DELETE FROM pol_rule WHERE rid={lifetime};'), permitted=False, platform_complete=False)
        older = f"INSERT INTO pol_scope_rev VALUES('account',777,1); INSERT INTO pol_rule SELECT 9001,scope_kind,scope_key,1,rule_key,0,selector,kind,duration_seconds,anchor,gen FROM pol_rule WHERE rid={target};"
        expect('older_lower_revision_ignored', verdict(db, now, older), permitted=True, rules=base['rules'], negative=0)
        newest = (f"INSERT INTO pol_scope_rev VALUES('account',777,3); INSERT INTO pol_rule SELECT rid+9000,scope_kind,scope_key,3,rule_key,"
                  f"CASE WHEN rid={target} THEN 0 ELSE limit_microusd END,selector,kind,duration_seconds,anchor,gen FROM pol_rule WHERE scope_kind='account' AND scope_key=777 AND revision=2;")
        expect('newest_lowered_limit_refuses', verdict(db, now, newest), permitted=False, negative=1, rules=base['rules'])
        pending = "INSERT INTO pol_projection VALUES(8888,'account',777,'r0','{}','lifetime',NULL,NULL,999999999999999999); INSERT INTO pol_bucket VALUES(8888,'-infinity',999999999999999999);"
        v = verdict(db, now, pending)
        expect('pending_unbound_generation_ignored', v, permitted=True, rules=base['rules'], min_headroom=base['min_headroom'])

        # Old unknown exposure outside the current window, then late settlement into the original bucket.
        i = int(sql(db, "SELECT nextval('new_op');"))
        step = lambda action, amount='NULL': f"SELECT pol_transition({i},1,'{action}',{amount});"
        r900 = rid(db, 'account', 1, 'r7')
        before_now, before_then = rule_row(db, r900, now), rule_row(db, r900, '2026-03-29 10:30:00+00')
        got = sql(db, f"BEGIN; {LOCK} {step('open')}{step('reserve')}{step('authorize')} UPDATE att SET sent_at='2026-03-29 10:30:00+00' WHERE id={i}; {step('unknown')}{step('close')} COMMIT;")
        check('old_unknown.transitions', ''.join(x for x in got.splitlines() if x), 'ttttt')
        held_before = int(before_now.split(',')[0])
        row = rule_row(db, r900, now).split(',')
        check('old_unknown.held_retained_outside_window', f'{int(row[0]) - held_before}:{row[1]}', f"40000:{before_now.split(',')[1]}")
        compare(db, 'old_unknown', now)
        got = sql(db, f"BEGIN; {LOCK} {step('settle', '0.12500001')} COMMIT;")
        check('late_settlement.applied', ''.join(x for x in got.splitlines() if x), 't')
        row_then, row_now = rule_row(db, r900, '2026-03-29 10:30:00+00').split(','), rule_row(db, r900, now).split(',')
        check('late_settlement.original_window_debit', str(int(row_then[1]) - int(before_then.split(',')[1])), '125001')
        check('late_settlement.current_window_unchanged', f'{row_now[0]}:{row_now[1]}', ':'.join(before_now.split(',')[:2]))
        compare(db, 'late_settlement_current', now)
        compare(db, 'late_settlement_original', '2026-03-29 10:30:00+00')

        # ---------- Transaction controls ----------
        w, r = session(db), session(db)
        a = session(db)
        lane = lambda: sql(db, "SELECT revision||':'||mode||':'||(SELECT count(*) FROM lane_action) FROM lane;")

        def waiting(s_pid, label):
            deadline = time.monotonic() + 15
            while sql(db, f"SELECT count(*) FROM pg_locks WHERE pid={s_pid} AND locktype='advisory' AND NOT granted;") != '1':
                if time.monotonic() > deadline:
                    raise RuntimeError(label + ': contender never waited')
            check(label, 'waiting', 'waiting')

        # A: writer holds the lock, commits an over-limit mutation; resume starts while it is held.
        platform_rid = rid(db, 'platform', 0, 'r0')
        stamp = sql(db, 'SELECT clock_timestamp();')
        h, s = amounts(db, platform_rid, stamp)
        sql(db, f'UPDATE pol_rule SET limit_microusd={h + s} WHERE rid={platform_rid};')  # exact zero before the writer
        check('A.healthy_before_writer', str(verdict(db, stamp)['permitted']), 'True')
        op_a = int(sql(db, "SELECT nextval('new_op');"))
        got = w.do(f"BEGIN; {LOCK} SELECT pol_transition({op_a},1,'open');")
        check('A.writer_mutation', got[-1], 't')
        pid = r.do('SELECT pg_backend_pid();')[0]
        mark = r.send(f"BEGIN;\n\\timing on\n{LOCK}\n\\timing off\n{resume('clock_timestamp()', 'resume-A', 1)};\nCOMMIT;")
        waiting(pid, 'A.resume_waits_for_writer')
        writer_before_commit = w.do('SELECT clock_timestamp();')[0]
        w.do('COMMIT;')
        got = r.wait(mark)
        va = json.loads(got[-1])
        receipt['transactions']['A'] = {'lock_wait': got[0], 'writer_clock_before_commit': writer_before_commit, 'resume_tx_started': va['tx_started'], 'sampled_at': va['sampled_at'], 'verdict': va}
        check('A.refused_on_committed_mutation', f"{va['permitted']}:{va['applied']}:{va['actions']}:{va['min_headroom']}", 'False:0:0:-100000')
        order = sql(db, f"SELECT ('{va['tx_started']}'::timestamptz < '{writer_before_commit}'::timestamptz)::text||':'||('{va['sampled_at']}'::timestamptz > '{writer_before_commit}'::timestamptz)::text;")
        check('A.tx_began_before_commit:sample_after_commit', order, 'true:true')
        check('A.lane_unchanged', lane(), '1:stopped:0')

        # B: healthy resume commits first; a writer queued behind it stays permitted and visible afterwards.
        sql(db, f'UPDATE pol_rule SET limit_microusd=limit_microusd+100000 WHERE rid={platform_rid};')  # back to exact zero
        got = r.do(f"BEGIN; {LOCK} {resume('clock_timestamp()', 'resume-B', 1)};")
        vb = json.loads(got[-1])
        check('B.resume_permitted_inside_tx', f"{vb['permitted']}:{vb['applied']}:{vb['actions']}:{vb['min_headroom']}", 'True:1:1:0')
        op_b = int(sql(db, "SELECT nextval('new_op');"))
        pid = w.do('SELECT pg_backend_pid();')[0]
        mark = w.send(f"BEGIN; {LOCK} SELECT pol_transition({op_b},1,'open'); COMMIT;")
        waiting(pid, 'B.writer_waits_for_resume')
        r.do('COMMIT;')
        check('B.later_writer_permitted', w.wait(mark)[-1], 't')
        check('B.lane_after_resume', lane(), '2:synthetic_only:1')
        expect('B.subsequent_evaluation_sees_writer', verdict(db, sql(db, 'SELECT clock_timestamp();')), permitted=False, min_headroom=-100000)
        sql(db, f'UPDATE pol_rule SET limit_microusd={BIG} WHERE rid={platform_rid};')

        # C: candidate cancelled by statement_timeout behind a scratch relation blocker.
        sql(db, "UPDATE lane SET mode='stopped';")
        before = lane()
        a.do('BEGIN; LOCK TABLE pol_bucket IN ACCESS EXCLUSIVE MODE;')
        p = psql(db, f"BEGIN;\nSET LOCAL statement_timeout='500ms';\n{LOCK}\n{resume('clock_timestamp()', 'resume-C', 2)};\n\\echo SQLSTATE :LAST_ERROR_SQLSTATE\nCOMMIT;\n\\echo COMMIT_TAG :SQLSTATE\n", stop='0', check=False)
        a.do('ROLLBACK;')
        receipt['transactions']['C'] = {'stdout': p.stdout, 'stderr': p.stderr, 'returncode': p.returncode}
        check('C.sqlstate', next(x for x in p.stdout.splitlines() if x.startswith('SQLSTATE')), 'SQLSTATE 57014')
        check('C.lane_and_actions_unchanged', lane(), before)

        # D: successful resume then explicit rollback.
        inside_tx = sql(db, f"BEGIN; {LOCK} {resume('clock_timestamp()', 'resume-D', 2)}; SELECT revision||':'||mode||':'||(SELECT count(*) FROM lane_action) FROM lane; ROLLBACK;").splitlines()
        vd = json.loads(inside_tx[-2])
        check('D.applied_inside_tx', f"{vd['applied']}:{inside_tx[-1]}", '1:3:synthetic_only:2')
        check('D.rollback_leaves_state', lane(), before)
        for s in sessions:
            s.close()
        sessions.clear()
        sql('postgres', 'DROP DATABASE correct;')

        # ---------- Inventory and performance profiles ----------
        for name, accounts, per_scope in (('p1', 1000, 4), ('p2', 9900, 4), ('p3', 9900, 20)):
            prof = receipt['profiles'][name] = {'accounts': accounts, 'rules_per_nonempty_scope': per_scope}
            print('PROFILE', name, flush=True)
            prof['setup_seconds'] = build(name, accounts, profile_inventory(accounts, per_scope))
            prof['inventory'] = json.loads(sql(name, """SELECT json_build_object(
              'scopes',(SELECT count(*) FROM (SELECT DISTINCT scope_kind,scope_key FROM pol_scope_rev) q),
              'effective_rules',(SELECT count(*) FROM pol_rule WHERE revision=2),'older_revision_rules',(SELECT count(*) FROM pol_rule WHERE revision=1),
              'effective_by_kind',(SELECT json_object_agg(kind,c) FROM (SELECT kind,count(*) c FROM pol_rule WHERE revision=2 GROUP BY kind) q),
              'account_scopes_without_settled_facts',(SELECT count(*) FROM pol_scope_rev h WHERE h.scope_kind='account' AND h.revision=2
                 AND NOT EXISTS(SELECT 1 FROM op o JOIN att a ON a.op_id=o.id WHERE o.account=h.scope_key AND a.state='settled')),
              'bucket_rows',(SELECT count(*) FROM pol_bucket),
              'projection_bytes',pg_total_relation_size('pol_projection'),'bucket_bytes',pg_total_relation_size('pol_bucket'),
              'rule_inventory_bytes',pg_total_relation_size('pol_rule')+pg_total_relation_size('pol_scope_rev'),
              'database_bytes',pg_database_size(current_database()));"""))
            s = session(name)
            revision = [1]

            def sample(kind, index):
                try:
                    lines = s.do(f"BEGIN ISOLATION LEVEL READ COMMITTED;\n\\timing on\n{LOCK}\n{resume('clock_timestamp()', f'{kind}-{index}', revision[0])};\nCOMMIT;\n\\timing off", timeout=90)
                except RuntimeError as e:
                    prof['sample_error'] = str(e)[-600:]
                    return None
                times = [float(re.match(r'Time: ([0-9.]+) ms', x).group(1)) for x in lines if x.startswith('Time:')]
                v = json.loads(next(x for x in lines if x.startswith('{')))
                revision[0] += v['applied']
                return {'lock_wait_ms': times[0], 'query_ms': times[1], 'after_lock_through_commit_ms': round(times[1] + times[2], 3),
                        'rules': v['rules'], 'permitted': v['permitted'], 'negative': v['negative'], 'applied': v['applied']}

            warm = [sample('warm', k) for k in range(2)]
            if None in warm:
                prof['completed'] = False
                continue
            prof['warmup'] = warm
            prof['healthy'] = [sample('healthy', k) for k in range(5)]
            if None in prof['healthy']:
                prof['completed'] = False
                continue
            check(f'{name}.healthy_all_permitted_complete', str(all(x['permitted'] and x['applied'] == 1 and x['rules'] == prof['inventory']['effective_rules'] for x in prof['healthy'])), 'True')
            stamp = sql(name, 'SELECT clock_timestamp();')
            prof['explain'] = sql(name, f"SET statement_timeout='30s'; BEGIN; {LOCK} EXPLAIN (ANALYZE, BUFFERS) {evaluation('clock_timestamp()')}; ROLLBACK;")
            try:
                compare(name, f'{name}.healthy_oracle', stamp)
                # Distant violation: last account's lifetime rule.
                far = rid(name, 'account', accounts, 'r0')
                h, st = amounts(name, far, stamp)
                assert h + st > 0
                sql(name, f'UPDATE pol_rule SET limit_microusd={h + st - 1} WHERE rid={far};')
                prof['distant_violation'] = [sample('violating', k) for k in range(5)]
                check(f'{name}.distant_violation_refused', str(all(x and not x['permitted'] and x['applied'] == 0 and x['negative'] == 1 and x['rules'] == prof['inventory']['effective_rules'] for x in prof['distant_violation'])), 'True')
                compare(name, f'{name}.violating_oracle', stamp)
                prof['completed'] = True
            except subprocess.TimeoutExpired as e:
                prof['oracle_incomplete'] = repr(e)[:300]
                prof['completed'] = False
            except RuntimeError as e:
                if '57014' not in str(e) and 'statement timeout' not in str(e):
                    raise
                prof['oracle_incomplete'] = str(e)[-600:]
                prof['completed'] = False
            print(json.dumps({k: v for k, v in prof.items() if k != 'explain'}), flush=True)
            s.close()
            sessions.clear()
            sql('postgres', f'DROP DATABASE {name};')
        receipt['completed'] = True
    except BaseException as e:
        receipt['completed'] = False
        receipt['error'] = repr(e)[:4000]
        raise
    finally:
        for s in sessions:
            s.close()
        if cid is not None and len(cid) == 64:
            cleaned = run(['docker', 'rm', '-f', '-v', cid], timeout=60, check=False)
            receipt['cleanup'] = {'returncode': cleaned.returncode, 'stderr': cleaned.stderr}
        out.write_text(json.dumps(receipt, indent=1) + '\n', encoding='utf-8')
        print('Receipt:', out, flush=True)


if __name__ == '__main__':
    main()
