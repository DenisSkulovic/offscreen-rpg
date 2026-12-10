#!/usr/bin/env python3
"""RET-D01 design-only native search discriminator. No actual product tables or authority.
Run from anywhere: python3 postgres-search.py --run. Uses a new disposable local
container, cached pinned image only, no host port, mount, cluster or external DB.
"""
import argparse
import json
import os
import re
import statistics
import subprocess
import time
import uuid

IMAGE = 'postgres:18.7-trixie'
DB = 'retrieval_specimen'

# Synthetic owner-resolved scopes, not a production authorization implementation.
DDL = r'''
CREATE TABLE source_body (id bigint PRIMARY KEY, body text NOT NULL);
CREATE TABLE member_version (
  id bigint PRIMARY KEY, collection_id int NOT NULL, document_id bigint NOT NULL,
  from_edition int NOT NULL, to_edition int, path text COLLATE "C" NOT NULL,
  private boolean NOT NULL, body_id bigint NOT NULL REFERENCES source_body(id),
  CHECK (to_edition IS NULL OR to_edition > from_edition)
);
CREATE INDEX members_at ON member_version(collection_id,from_edition,to_edition);
CREATE TABLE admitted_scope (scope text NOT NULL, collection_id int NOT NULL,
  edition int NOT NULL, include_private boolean NOT NULL, PRIMARY KEY(scope,collection_id));
INSERT INTO admitted_scope VALUES ('writer',1,2,true),('writer',2,1,false),
  ('player',1,2,false),('history',1,1,true),('ordinary',2,2,false),('other',3,2,true);
CREATE VIEW eligible AS
 SELECT s.scope, m.* FROM admitted_scope s JOIN member_version m
 ON s.collection_id=m.collection_id AND m.from_edition<=s.edition
 AND (m.to_edition IS NULL OR s.edition<m.to_edition)
 AND (NOT m.private OR s.include_private);
-- In the real system exact source bytes live in Text Versioning, not this fixture table.
INSERT INTO source_body VALUES
 (1,'Mara knows only the rumor called Old Beacon.'),
 (2,'Mara heard the lighthouse warning but never learned its location.'),
 (3,'A private revelation: secret lantern password is tideglass.'),
 (4,'Adopted old chart: amber compass, storm passage.'),
 (5,'New live chart: silver compass, changed passage.'),
 (6,'tideglass tideglass amber compass lighthouse Mara hidden foreign record'),
 (7,'Mara ' || repeat('quiet cedar wind ',400) || ' lighthouse'),
 (8,U&'\+01F680 e\0301' || E'\r\n100%_\\literal'),
 (9,'Mara ' || repeat('quiet cedar wind ',400) || ' traitor'),
 (10,repeat('word ',17000)||'tailclue covenant'),
 (11,'Lietuvos miškai ir Vilniaus gatvės. Русский маяк. running runners run.'),
 (12,'The captain promised to protect his sister at any cost.'),
 (13,'A removed document contains retiredbeacon.'),
 (14,'Mara distrusts the captain.'),
 (15,'The existing file will be renamed.'),
 (16,'The existing file will be deleted.');
INSERT INTO member_version VALUES
 (1,1,1,1,2,'characters/mara-old.md',false,1),
 (2,1,1,2,NULL,'characters/mara.md',false,2),
 (3,1,3,2,NULL,'private/plan.md',true,3),
 (4,2,4,1,2,'maps/old.md',false,4),
 (5,2,4,2,NULL,'maps/current.md',false,5),
 (6,3,6,1,NULL,'hidden/record.md',true,6),
 (7,1,7,2,NULL,'manuscript/distant.md',false,7),
 (8,1,8,2,NULL,'notes/unicode.md',false,8),
 (9,1,9,2,NULL,'manuscript/traitor.md',false,9),
 (10,2,10,1,NULL,'books/long.md',false,10),
 (11,1,11,2,NULL,'notes/multilingual.md',false,11),
 (12,1,12,2,NULL,'manuscript/sister.md',false,12),
 (13,1,13,1,2,'removed.md',false,13),
 (14,1,14,2,NULL,'characters/captain.md',false,14),
 (15,1,15,2,NULL,'old-path.md',false,15),
 (16,1,16,2,NULL,'delete-me.md',false,16),
 -- Metadata-only rename points to existing immutable body: no new body projection.
 (17,2,10,0,1,'books/old-long.md',false,10);
-- 1000 story + 4000 reference + 2000 other current documents; 1000 old versions.
-- Deterministic thematic text, varied document sizes; compressible synthetic corpus,
-- not representative literary content or independent retrieval relevance judgments.
INSERT INTO source_body
 SELECT 10000+i, 'Record '||i||' '||string_agg(
   (ARRAY['harbor boats sail in rain; a merchant writes a letter. ',
          'forest cedar moss and stone; a hunter follows tracks. ',
          'castle guards prepare a feast; a herald carries news. ',
          'market copper silver and grain; a traveller buys bread. ',
          'mountain winter frost and wind; villagers mend a bridge. ',
          'river willow reeds and sand; a fisherman watches clouds. ',
          'garden flowers seeds and soil; a keeper gathers herbs. ',
          'desert stars dunes and dust; a caravan rests at dusk. '])
    [1+((i*13+j*7+j*j)%8)] || ' folio ' || ((i*17+j*11)%257), ' ' ORDER BY j)
 FROM generate_series(1,8000) i
 CROSS JOIN LATERAL generate_series(1,CASE WHEN i<=1000 THEN 31 ELSE 120 END) j
 GROUP BY i;
INSERT INTO member_version
 SELECT 10000+i, CASE WHEN i<=1000 THEN 1 WHEN i<=5000 THEN 2 WHEN i<=7000 THEN 3 ELSE 1 END,
  CASE WHEN i>7000 THEN 10000+i-7000 ELSE 10000+i END,
  CASE WHEN i<=1000 THEN 2 ELSE 1 END,
  CASE WHEN i>7000 THEN 2 ELSE NULL END,
  'generated/doc-'||CASE WHEN i>7000 THEN i-7000 ELSE i END||'.md',false,10000+i
 FROM generate_series(1,8000) i;
CREATE TABLE search_body (
 id bigint PRIMARY KEY, body text NOT NULL,
 fts tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig,body)) STORED
);
INSERT INTO search_body(id,body) SELECT id,body FROM source_body;
CREATE TABLE search_chunk (
 body_id bigint NOT NULL, start_char int NOT NULL, body text NOT NULL,
 fts tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig,body)) STORED,
 PRIMARY KEY(body_id,start_char)
);
-- Character windows only for the discriminator, not a selected chunker. Some boundaries
-- split words: quantify this risk rather than pretending chunks implement doc Boolean logic.
INSERT INTO search_chunk(body_id,start_char,body)
 SELECT id,p,substring(body FROM p FOR 1800) FROM search_body
 CROSS JOIN LATERAL generate_series(1,char_length(body),1600) p;
ANALYZE;
'''


def require(ok, label):
    if not ok:
        raise RuntimeError(label)


def docker(*args, timeout=30, check=True):
    return subprocess.run(['docker', *args], text=True, capture_output=True,
                          timeout=timeout, check=check)


def literal(value):
    # Only fixture-generated constants; production queries must use bound parameters.
    return "'" + value.replace("'", "''") + "'"


def pattern(value):
    return '%' + value.replace('!', '!!').replace('%', '!%').replace('_', '!_') + '%'


def scope_filter(scope):
    return 'e.scope='+literal(scope)


def exact(scope, query, mode='like'):
    if mode == 'scan':
        table = 'source_body'
        pred = 'strpos(b.body,'+literal(query)+')>0'
    else:
        table = 'search_body'
        pred = 'b.body COLLATE "C" LIKE '+literal(pattern(query))+" ESCAPE '!'"
    return (f'SELECT e.id FROM eligible e JOIN {table} b ON b.id=e.body_id '
            f'WHERE {scope_filter(scope)} AND {pred} ORDER BY e.id')


def lexical(scope, query, chunks=False, limit=10):
    q = "websearch_to_tsquery('simple'::regconfig,"+literal(query)+')'
    rank = f'ts_rank_cd(b.fts,{q})'
    if chunks:
        return (f'SELECT e.id,max({rank}) AS rank FROM eligible e JOIN search_chunk b '
                f'ON b.body_id=e.body_id WHERE {scope_filter(scope)} AND b.fts @@ {q} '
                f'GROUP BY e.id ORDER BY rank DESC,e.id LIMIT {limit}')
    return (f'SELECT e.id,{rank} AS rank FROM eligible e JOIN search_body b ON b.id=e.body_id '
            f'WHERE {scope_filter(scope)} AND b.fts @@ {q} ORDER BY rank DESC,e.id LIMIT {limit}')


class Lab:
    def __init__(self,cid):
        self.cid=cid
        self.passed=[]

    def sql(self, stmt, timeout=30):
        cmd=['docker','exec','-i',self.cid,'psql','-X','-qAt','-v','ON_ERROR_STOP=1',
             '-U','postgres','-d',DB]
        # Bounded server and client; input and output are wholly synthetic.
        p=subprocess.run(cmd,input="SET statement_timeout='60s'; SET standard_conforming_strings=on;\n"+stmt+'\n',
                         text=True,capture_output=True,timeout=timeout)
        require(p.returncode==0, 'SQL failed: '+p.stderr[-3000:])
        return p.stdout.strip()

    def check(self,label,actual,expected):
        require(actual==expected, f'{label}: got {actual!r}, expected {expected!r}')
        self.passed.append(label)
        print('PASS:',label,flush=True)

    def ids(self,query):
        return [int(line.split('|')[0]) for line in self.sql(query).splitlines()]

    def timed(self,label,query):
        # 1 untimed warmup + 5 samples; report median and range, NOT statistically useful p95.
        self.sql(query)
        runs=[]
        plan=None
        for _ in range(5):
            plan=json.loads(self.sql('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) '+query))[0]
            runs.append(plan['Execution Time'])
        def nodes(n):
            yield n['Node Type']+(':'+n['Index Name'] if 'Index Name' in n else '')
            for sub in n.get('Plans',[]):
                yield from nodes(sub)
        root=plan['Plan']
        print('BENCH',json.dumps({'case':label,'server_ms_median':statistics.median(runs),
              'min_ms':min(runs),'max_ms':max(runs),'samples':runs,'last_plan':list(nodes(root)),
              'last_shared_hits':root.get('Shared Hit Blocks',0),'last_shared_reads':root.get('Shared Read Blocks',0)}),flush=True)

    def write_probe(self, label):
        # A controlled 32-body insert with actual generated vectors, then rollback.
        # Does not claim this is the real publication transaction or its lock time.
        stmt = ("INSERT INTO search_body(id,body) SELECT id+100000,body FROM source_body "
                "WHERE id BETWEEN 11001 AND 11032")
        plan = json.loads(self.sql('BEGIN; EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) '+stmt+'; ROLLBACK;'))[0]
        print('WRITE',json.dumps({'case':label,'rows':32,'server_ms':plan['Execution Time'],
              'shared_hits':plan['Plan'].get('Shared Hit Blocks',0),'shared_reads':plan['Plan'].get('Shared Read Blocks',0)}),flush=True)
        self.check(label+' rollback removed prepared rows',self.sql('SELECT count(*) FROM search_body WHERE id>=100000'),'0')

    def create_index(self,name,sql):
        start=time.monotonic()
        self.sql(sql,timeout=120)
        print('INDEX',json.dumps({'name':name,'wall_seconds':round(time.monotonic()-start,3),
              'bytes':int(self.sql(f"SELECT pg_relation_size('{name}')"))}),flush=True)


def exercise(lab):
    print('PostgreSQL:',lab.sql('SHOW server_version'),flush=True)
    start=time.monotonic()
    lab.sql(DDL,timeout=120)
    print('FIXTURE',json.dumps({'load_wall_seconds':round(time.monotonic()-start,3),
        'counts_bytes':lab.sql('SELECT count(*),sum(octet_length(body)) FROM source_body'),
        'versions':lab.sql('SELECT count(*) FROM member_version'),
        'writer_visible':lab.sql("SELECT count(*) FROM eligible WHERE scope='writer'"),
        'chunks':lab.sql('SELECT count(*) FROM search_chunk')}),flush=True)
    # Exact authorized view and candidate matching. Scope is pre-resolved synthetic data.
    for scope,q,expect in [('writer','Old Beacon',[]),('history','Old Beacon',[1]),
                           ('writer','amber compass',[4]),('ordinary','amber compass',[]),
                           ('ordinary','silver compass',[5]),('writer','silver compass',[]),
                           ('writer','tideglass',[3]),('player','tideglass',[]),
                           ('other','tideglass',[6]),('writer','retiredbeacon',[]),
                           ('history','retiredbeacon',[13]),('writer','100%_\\literal',[8]),
                           ('writer','🚀 e\u0301\r\n',[8]),('writer','é',[])]:
        lab.check(f'scan {scope} {q!r}',lab.ids(exact(scope,q,'scan')),expect)
        lab.check(f'LIKE {scope} {q!r}',lab.ids(exact(scope,q)),expect)
    lab.check('one indexed body shared by two exact metadata versions',
              lab.sql('SELECT count(*) FROM member_version WHERE body_id=10'),'2')
    lab.check('whole-document distant AND',7 in lab.ids(lexical('writer','Mara lighthouse')),True)
    lab.check('passage-local distant AND misses document',7 in lab.ids(lexical('writer','Mara lighthouse',True)),False)
    lab.check('whole-document negation excludes traitor',9 in lab.ids(lexical('writer','Mara -traitor')),False)
    lab.check('passage-local negation admits document with distant exclusion',9 in lab.ids(lexical('writer','Mara -traitor',True)),True)
    # Late phrase observation: PG position clamping can affect a whole vector; do not prestate exact result.
    print('LONG_PHRASE',json.dumps({'whole':lab.ids(lexical('writer','"tailclue covenant"')),
                                      'chunks':lab.ids(lexical('writer','"tailclue covenant"',True))}),flush=True)
    lab.check('tail phrase available through exact literal',lab.ids(exact('writer','tailclue covenant')),[10])
    # Synthetic query judgments, reported rather than tuned; no held-out quality claim.
    for q,gold in [('Mara lighthouse',{2,7}),('tideglass',{3}),('amber compass',{4}),
                   ('Vilniaus gatvės',{11}),('Русский маяк',{11}),('familial obligation',{12})]:
        outcomes={}
        for name,ch in [('whole',False),('passage',True)]:
            hits=lab.ids(lexical('writer',q,ch,5))
            outcomes[name]={'ids':hits,'recall_at_5':len(set(hits)&gold)/len(gold),
                           'reciprocal_rank':next((1/(i+1) for i,x in enumerate(hits) if x in gold),0)}
        print('QUALITY',json.dumps({'query':q,'gold':sorted(gold),'results':outcomes},ensure_ascii=False),flush=True)
    # Freshness and failed publication: source projection absent vs no matches.
    coverage="SELECT count(*) FROM eligible e LEFT JOIN search_body b ON b.id=e.body_id WHERE e.scope='writer' AND b.id IS NULL"
    lab.check('initial eligible coverage complete',lab.sql(coverage),'0')
    lab.check('rollback leaves projection unchanged',lab.sql('BEGIN; DELETE FROM search_body WHERE id=2; ROLLBACK; '+coverage),'0')
    lab.check('missing eligible projection is distinguishable',lab.sql('BEGIN; DELETE FROM search_body WHERE id=2; '+coverage+'; ROLLBACK;'),'1')
    # Fixture of a separately authorized private overlay. No mutation to committed sources.
    lab.sql("CREATE TABLE working_change (task text,document_id bigint,path text,body text,stamp int,removed boolean);"
            "INSERT INTO working_change VALUES "
            "('attempt-a',14,'characters/captain.md','Mara trusts the captain.',2,false),"
            "('attempt-a',15,'new-path.md','The existing file will be renamed.',3,false),"
            "('attempt-a',16,'delete-me.md',NULL,4,true),"
            "('attempt-a',90,'new.md','Fresh private draft.',5,false),"
            "('attempt-b',91,'other.md','Foreign private draft.',1,false)")
    overlay = """WITH changed AS (SELECT * FROM working_change WHERE task='attempt-a'),
      working_view AS (
        SELECT e.document_id,e.path,b.body,'committed' AS kind FROM eligible e JOIN source_body b ON b.id=e.body_id
        WHERE e.scope='writer' AND e.collection_id=1 AND NOT EXISTS
          (SELECT 1 FROM changed c WHERE c.document_id=e.document_id)
        UNION ALL SELECT document_id,path,body,'working' FROM changed WHERE NOT removed)
      SELECT document_id,path,kind FROM working_view WHERE document_id IN (14,15,16,90,91) ORDER BY document_id"""
    lab.check('overlay masks changed and deleted bases, exposes new and renamed path, excludes other attempt',
              lab.sql(overlay),'14|characters/captain.md|working\n15|new-path.md|working\n90|new.md|working')
    lab.check('explicit committed view retains original deleted candidate',lab.ids(exact('writer','The existing file will be deleted.')),[16])
    # Comparison before and after each index. Actual planner may choose not to use it.
    rare='amber compass'; common='harbor'; short='a'
    for name,q in [('rare',rare),('common',common),('short',short)]:
        lab.timed('scan literal '+name,exact('writer',q,'scan')+' LIMIT 20')
        lab.timed('LIKE no trigram '+name,exact('writer',q)+' LIMIT 20')
    for ch in [False,True]:
        for q in [rare,common]:
            lab.timed(('chunk' if ch else 'whole')+' FTS no GIN '+q,lexical('writer',q,ch))
    lab.write_probe('whole before indexes')
    lab.create_index('search_body_fts_gin','CREATE INDEX search_body_fts_gin ON search_body USING GIN(fts)')
    lab.create_index('search_chunk_fts_gin','CREATE INDEX search_chunk_fts_gin ON search_chunk USING GIN(fts)')
    lab.sql('CREATE EXTENSION pg_trgm')
    lab.create_index('search_body_trgm_gin','CREATE INDEX search_body_trgm_gin ON search_body USING GIN ((body COLLATE "C") gin_trgm_ops)')
    lab.sql('ANALYZE')
    lab.write_probe('whole after FTS and trigram indexes')
    for name,q in [('rare',rare),('common',common),('short',short)]:
        lab.timed('LIKE trigram '+name,exact('writer',q)+' LIMIT 20')
        lab.check('trigram equivalence '+name,lab.ids(exact('writer',q)),lab.ids(exact('writer',q,'scan')))
    for ch in [False,True]:
        for q in [rare,common]:
            lab.timed(('chunk' if ch else 'whole')+' FTS GIN '+q,lexical('writer',q,ch))
    before=lab.sql(lexical('writer','Mara lighthouse'))
    # Foreign high-relevance rows cannot alter scoped visible scores, top K or coverage.
    lab.sql("INSERT INTO source_body VALUES(90001,'Mara lighthouse Mara lighthouse');"
            "INSERT INTO search_body(id,body) SELECT id,body FROM source_body WHERE id=90001;"
            "INSERT INTO member_version VALUES(90001,3,90001,1,NULL,'other/new.md',false,90001)")
    lab.check('foreign higher-score addition cannot alter visible ranked results',lab.sql(lexical('writer','Mara lighthouse')),before)
    lab.check('foreign insert cannot alter writer coverage',lab.sql(coverage),'0')
    print('RELATIONS',lab.sql("SELECT relname||':'||pg_total_relation_size(oid) FROM pg_class WHERE relname IN ('source_body','member_version','search_body','search_chunk') ORDER BY relname"),flush=True)
    print(f'{len(lab.passed)}/{len(lab.passed)} checks passed; raw SQL synthetic scopes only. Real roles, AUTHZ, concurrency, object read, index worker, exact Agents wire, held-out relevance, cold/concurrent latency NOT RUN.',flush=True)


def self_check():
    require(pattern('a!%_\\b')=='%a!!!%!_\\b%','literal wildcard escaping')
    require(literal("a'b")=="'a''b'",'SQL fixture quoting')
    require('LIMIT 10' in lexical('writer','q'),'rank page bound')
    require('GROUP BY e.id' in lexical('writer','q',True),'chunk dedup')
    require('e.scope=' in exact('writer','q'),'scope predicate')
    print('5/5 pure query-builder checks; SQL NOT RUN.')


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    m=ap.add_mutually_exclusive_group(required=True)
    m.add_argument('--run',action='store_true',help='authorize a fresh disposable local container only')
    m.add_argument('--self-check',action='store_true')
    args=ap.parse_args()
    if args.self_check:
        self_check();return
    require(not any(os.environ.get(k) for k in ('DOCKER_HOST','DOCKER_CONTEXT','DOCKER_TLS_VERIFY','DOCKER_CERT_PATH')),'Docker endpoint override; refuse')
    context=docker('context','show').stdout.strip()
    endpoint=json.loads(docker('context','inspect',context).stdout)[0]['Endpoints']['docker']['Host']
    require(endpoint.startswith('unix://') or endpoint in ('npipe:////./pipe/docker_engine','npipe:////./pipe/dockerDesktopLinuxEngine'),'local Docker transport required')
    require(docker('info','--format','{{.OSType}}').stdout.strip()=='linux','Linux Docker engine required')
    image_id=docker('image','inspect','--format','{{.Id}}',IMAGE).stdout.strip()
    require(re.fullmatch(r'sha256:[0-9a-f]{64}',image_id) is not None,'cached pinned image unavailable')
    name='ret-d01-specimen-'+uuid.uuid4().hex
    cid=None
    try:
        cid=docker('create','--pull','never','--name',name,'--label','offscreen.design=RET-D01',
                   '--network','none','--memory','768m','--pids-limit','128',
                   '--tmpfs','/var/lib/postgresql:rw,size=512m','-e','POSTGRES_HOST_AUTH_METHOD=trust',
                   '-e',f'POSTGRES_DB={DB}',image_id,'postgres','-c','listen_addresses=',
                   '-c','shared_buffers=32MB','-c','max_connections=16','-c','maintenance_work_mem=32MB').stdout.strip()
        require(re.fullmatch(r'[0-9a-f]{64}',cid) is not None,'invalid created container ID')
        print('Owned disposable container:',cid,'image:',image_id,flush=True)
        docker('start',cid)
        deadline=time.monotonic()+45
        while time.monotonic()<deadline:
            p=docker('exec',cid,'sh','-c','test "$(cat /proc/1/comm)" = postgres && pg_isready -q -U postgres -d retrieval_specimen',check=False,timeout=5)
            if p.returncode==0:break
            time.sleep(.25)
        else:raise RuntimeError('disposable PostgreSQL not ready')
        exercise(Lab(cid))
    finally:
        if cid and re.fullmatch(r'[0-9a-f]{64}',cid):
            docker('rm','-f','-v',cid,timeout=30)
            print('Owned disposable container removed:',cid,flush=True)


if __name__=='__main__':
    main()
