#!/usr/bin/env python3
"""Design-only native discriminators for WSP-D01 revised E1, not installed SQL.
Uses the existing explicitly authorized, cached-image-only disposable lab.
Synthetic owner rows model a cooperating consumer's lock/fence; no actual AuthZ.
"""
import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location('wsp_native_lab', Path(__file__).with_name('postgres-mechanisms.py'))
lab_module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab_module)
Session = lab_module.Session
require = lab_module.require
ROOT = lab_module.ROOT
OTHER = lab_module.OTHER
OWNER = lab_module.OWNER
SCOPE = lab_module.SCOPE

# Small illustrative SQL-only operations; fixed synthetic inputs, no application entrypoint.
# Full path and command validation, quotas and exact JS canonical fingerprint are separate.
DDL = r"""
CREATE TABLE probe_owner (
 scope_id uuid PRIMARY KEY, fence bigint NOT NULL, live boolean NOT NULL,
 settled boolean NOT NULL DEFAULT false
);
CREATE TABLE workspace (
 id uuid PRIMARY KEY, custodian_id uuid NOT NULL, scope_id uuid NOT NULL,
 expires_at timestamptz, closed_at timestamptz,
 revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0),
 receipt_epoch bigint NOT NULL DEFAULT 1 CHECK(receipt_epoch>0)
);
CREATE TABLE workspace_entry (
 workspace_id uuid NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
 path text COLLATE "C" NOT NULL, parent_path text COLLATE "C" NOT NULL,
 kind text NOT NULL CHECK(kind IN ('file','directory')),
 stamp bigint NOT NULL CHECK(stamp>0), body text,
 PRIMARY KEY(workspace_id,path),
 CHECK(octet_length(path) BETWEEN 1 AND 1024),
 CHECK((kind='file' AND body IS NOT NULL AND octet_length(body)<=524288)
       OR (kind='directory' AND body IS NULL))
);
CREATE INDEX workspace_entry_parent_idx ON workspace_entry(workspace_id,parent_path,path);
CREATE TABLE workspace_mutation (
 workspace_id uuid NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
 epoch bigint NOT NULL CHECK(epoch>0), operation_key text COLLATE "C" NOT NULL,
 fingerprint bytea NOT NULL CHECK(octet_length(fingerprint)=32),
 revision bigint NOT NULL CHECK(revision>0),
 PRIMARY KEY(workspace_id,epoch,operation_key), UNIQUE(workspace_id,revision)
);
-- Synthetic external owner anchor, then scoped root lock. Not a generic runtime API.
CREATE FUNCTION probe_lock(w uuid,c uuid,s uuid,f bigint, require_live boolean)
RETURNS workspace LANGUAGE plpgsql AS $$
DECLARE o probe_owner%ROWTYPE; r workspace%ROWTYPE;
BEGIN
 SELECT * INTO o FROM probe_owner WHERE scope_id=s FOR UPDATE;
 IF NOT FOUND OR o.fence<>f OR (require_live AND NOT o.live) THEN RETURN NULL; END IF;
 SELECT * INTO r FROM workspace WHERE id=w AND custodian_id=c AND scope_id=s FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN r;
END $$;
CREATE FUNCTION probe_write(w uuid,c uuid,s uuid,f bigint,e bigint,k text,p text,expected bigint,b text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE r workspace; prior workspace_mutation; old_stamp bigint; d bytea;
BEGIN
 r:=probe_lock(w,c,s,f,true);
 IF r.id IS NULL THEN RETURN 'denied'; END IF;
 IF r.closed_at IS NOT NULL OR (r.expires_at IS NOT NULL AND clock_timestamp()>=r.expires_at) THEN RETURN 'closed-or-expired'; END IF;
 IF r.receipt_epoch<>e THEN RETURN 'retired'; END IF;
 d:=sha256(convert_to(jsonb_build_array('fixture-v1','write',p,expected,b)::text,'UTF8'));
 SELECT * INTO prior FROM workspace_mutation WHERE workspace_id=w AND epoch=e AND operation_key=k;
 IF FOUND THEN
   IF prior.fingerprint<>d THEN RETURN 'conflict'; END IF;
   RETURN 'applied:'||prior.revision;
 END IF;
 SELECT stamp INTO old_stamp FROM workspace_entry WHERE workspace_id=w AND path=p AND kind='file';
 IF NOT FOUND OR old_stamp IS DISTINCT FROM expected THEN RETURN 'stale'; END IF;
 -- A tiny cap for this experiment, not the selected production capacity.
 IF (SELECT count(*) FROM workspace_mutation WHERE workspace_id=w AND epoch=e)>=3 THEN RETURN 'cap'; END IF;
 IF r.revision>=9223372036854775806 THEN RETURN 'exhausted'; END IF;
 UPDATE workspace SET revision=revision+1 WHERE id=w;
 UPDATE workspace_entry SET body=b, stamp=r.revision+1 WHERE workspace_id=w AND path=p AND kind='file';
 IF NOT FOUND THEN RAISE EXCEPTION 'fixture lost locked file'; END IF;
 INSERT INTO workspace_mutation VALUES(w,e,k,d,r.revision+1);
 RETURN 'applied:'|| (r.revision+1);
END $$;
CREATE FUNCTION probe_move(w uuid,c uuid,s uuid,f bigint,e bigint,k text,src text,dst text,expected bigint,root_rev bigint)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE r workspace; prior workspace_mutation; d bytea; n bigint;
BEGIN
 r:=probe_lock(w,c,s,f,true);
 IF r.id IS NULL THEN RETURN 'denied'; END IF;
 IF r.closed_at IS NOT NULL OR (r.expires_at IS NOT NULL AND clock_timestamp()>=r.expires_at) THEN RETURN 'closed-or-expired'; END IF;
 IF r.receipt_epoch<>e THEN RETURN 'retired'; END IF;
 d:=sha256(convert_to(jsonb_build_array('fixture-v1','move',src,dst,expected,root_rev)::text,'UTF8'));
 SELECT * INTO prior FROM workspace_mutation WHERE workspace_id=w AND epoch=e AND operation_key=k;
 IF FOUND THEN
   IF prior.fingerprint<>d THEN RETURN 'conflict'; END IF;
   RETURN 'applied:'||prior.revision;
 END IF;
 IF r.revision<>root_rev OR NOT EXISTS(SELECT 1 FROM workspace_entry WHERE workspace_id=w AND path=src AND kind='directory' AND stamp=expected) THEN RETURN 'stale'; END IF;
 -- This native probe uses root-level destinations only; full validation is in the pure fixture.
 IF src=dst OR strpos(dst,src||'/')=1 OR position('/' IN dst)>0 THEN RETURN 'invalid'; END IF;
 IF EXISTS(SELECT 1 FROM workspace_entry WHERE workspace_id=w AND (path=dst OR strpos(path,dst||'/')=1)) THEN RETURN 'collision'; END IF;
 IF (SELECT count(*) FROM workspace_mutation WHERE workspace_id=w AND epoch=e)>=3 THEN RETURN 'cap'; END IF;
 IF r.revision>=9223372036854775806 THEN RETURN 'exhausted'; END IF;
 UPDATE workspace_entry SET path=dst||substr(path,length(src)+1),
   parent_path=CASE WHEN path=src THEN '' ELSE dst||substr(parent_path,length(src)+1) END,
   stamp=r.revision+1
 WHERE workspace_id=w AND (path=src OR strpos(path,src||'/')=1);
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n=0 THEN RAISE EXCEPTION 'fixture empty move'; END IF;
 UPDATE workspace SET revision=revision+1 WHERE id=w;
 INSERT INTO workspace_mutation VALUES(w,e,k,d,r.revision+1);
 RETURN 'applied:'||(r.revision+1);
END $$;
CREATE FUNCTION probe_select(w uuid,c uuid,s uuid,f bigint,e bigint,p1 text,s1 bigint,p2 text,s2 bigint)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE r workspace; a text; b text;
BEGIN
 r:=probe_lock(w,c,s,f,true);
 IF r.id IS NULL OR r.receipt_epoch<>e OR r.closed_at IS NOT NULL OR
   (r.expires_at IS NOT NULL AND clock_timestamp()>=r.expires_at) THEN RETURN 'denied'; END IF;
 IF p1=p2 THEN RETURN 'duplicate'; END IF;
 SELECT body INTO a FROM workspace_entry WHERE workspace_id=w AND path=p1 AND kind='file' AND stamp=s1;
 IF NOT FOUND THEN RETURN 'stale'; END IF;
 SELECT body INTO b FROM workspace_entry WHERE workspace_id=w AND path=p2 AND kind='file' AND stamp=s2;
 IF NOT FOUND THEN RETURN 'stale'; END IF;
 RETURN jsonb_build_array(a,b)::text;
END $$;
CREATE FUNCTION probe_recover(w uuid,c uuid,s uuid,f bigint,e bigint,k text,p text,expected bigint,b text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE r workspace; prior workspace_mutation; d bytea;
BEGIN
 r:=probe_lock(w,c,s,f,false);
 IF r.id IS NULL OR r.receipt_epoch<>e THEN RETURN 'unknown'; END IF;
 d:=sha256(convert_to(jsonb_build_array('fixture-v1','write',p,expected,b)::text,'UTF8'));
 SELECT * INTO prior FROM workspace_mutation WHERE workspace_id=w AND epoch=e AND operation_key=k;
 IF FOUND THEN
   IF prior.fingerprint<>d THEN RETURN 'conflict'; END IF;
   RETURN 'applied:'||prior.revision;
 END IF;
 IF EXISTS(SELECT 1 FROM probe_owner WHERE scope_id=s AND NOT live AND settled) THEN RETURN 'no-committed-effect'; END IF;
 RETURN 'unknown';
END $$;
CREATE FUNCTION probe_retire(w uuid,c uuid,s uuid,f bigint,e bigint)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE r workspace;
BEGIN
 r:=probe_lock(w,c,s,f,false);
 IF r.id IS NULL THEN RETURN 'denied'; END IF;
 IF r.receipt_epoch<>e THEN RETURN 'retired'; END IF;
 IF r.closed_at IS NOT NULL OR (r.expires_at IS NOT NULL AND clock_timestamp()>=r.expires_at) THEN RETURN 'closed-or-expired'; END IF;
 IF NOT EXISTS(SELECT 1 FROM probe_owner WHERE scope_id=s AND NOT live AND settled) THEN RETURN 'unsettled'; END IF;
 IF e=9223372036854775807 THEN RETURN 'exhausted'; END IF;
 UPDATE workspace SET receipt_epoch=receipt_epoch+1 WHERE id=w;
 DELETE FROM workspace_mutation WHERE workspace_id=w AND epoch=e;
 RETURN 'rotated:'||(e+1);
END $$;
CREATE FUNCTION probe_close(w uuid,c uuid,s uuid,f bigint,e bigint,k text,root_rev bigint)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE r workspace; d bytea; prior workspace_mutation;
BEGIN
 r:=probe_lock(w,c,s,f,false);
 IF r.id IS NULL OR r.receipt_epoch<>e THEN RETURN 'denied'; END IF;
 d:=sha256(convert_to(jsonb_build_array('fixture-v1','close',root_rev)::text,'UTF8'));
 SELECT * INTO prior FROM workspace_mutation WHERE workspace_id=w AND epoch=e AND operation_key=k;
 IF FOUND THEN
   IF prior.fingerprint<>d THEN RETURN 'conflict'; END IF;
   RETURN 'closed:'||prior.revision;
 END IF;
 IF r.closed_at IS NOT NULL OR r.revision<>root_rev THEN RETURN 'stale'; END IF;
 IF NOT EXISTS(SELECT 1 FROM probe_owner WHERE scope_id=s AND NOT live AND settled) THEN RETURN 'unsettled'; END IF;
 IF r.revision=9223372036854775807 THEN RETURN 'exhausted'; END IF;
 DELETE FROM workspace_entry WHERE workspace_id=w;
 UPDATE workspace SET closed_at=clock_timestamp(),revision=revision+1 WHERE id=w;
 INSERT INTO workspace_mutation VALUES(w,e,k,d,r.revision+1);
 RETURN 'closed:'||(r.revision+1);
END $$;
CREATE FUNCTION probe_purge(w uuid,c uuid,s uuid,f bigint,e bigint, horizon timestamptz)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE r workspace;
BEGIN
 -- Fixture custodian lock before root; synthetic owner lock first, as in production offer.
 PERFORM 1 FROM probe_owner WHERE scope_id=s AND fence=f AND NOT live AND settled FOR UPDATE;
 IF NOT FOUND THEN RETURN 'unsettled'; END IF;
 PERFORM pg_advisory_xact_lock(1465077809,hashtext(c::text));
 r:=probe_lock(w,c,s,f,false);
 IF r.id IS NULL OR r.receipt_epoch<>e OR r.closed_at IS NULL OR clock_timestamp()<horizon THEN RETURN 'held'; END IF;
 DELETE FROM workspace WHERE id=w;
 RETURN 'purged';
END $$;
"""


def exercise(lab):
    print('PostgreSQL:', lab.sql('SHOW server_version;'), flush=True)
    require(lab.sql("SELECT current_database() || ':' || current_setting('server_encoding');") == lab_module.DB+':UTF8', 'wrong disposable database/encoding')
    lab.sql(DDL)
    lab.sql(f"""INSERT INTO probe_owner VALUES('{SCOPE}',1,true,false),('{OTHER}',1,true,false);
    INSERT INTO workspace(id,custodian_id,scope_id,revision) VALUES('{ROOT}','{OWNER}','{SCOPE}',1),('{OTHER}','{OWNER}','{OTHER}',1);
    INSERT INTO workspace_entry VALUES
    ('{ROOT}','a','','directory',1,NULL),('{ROOT}','a/sub','a','directory',1,NULL),
    ('{ROOT}','a/sub/人物.md','a/sub','file',1,'🪶'),('{ROOT}','ab','','directory',1,NULL),
    ('{ROOT}','ab/keep','ab','file',1,'sibling'),('{OTHER}','a','','file',1,'other');""")
    def call(name, *args, root=ROOT, scope=SCOPE, fence=1, epoch=1):
        def lit(x):
            if isinstance(x,int): return str(x)
            if x is None: return 'NULL'
            return "'"+x.replace("'","''")+"'"
        return f"SELECT probe_{name}({','.join(map(lit,(root,OWNER,scope,fence,epoch,*args)))});"
    def state():
        return lab.sql(f"SELECT revision||':'||receipt_epoch FROM workspace WHERE id='{ROOT}';")
    p='a/sub/人物.md'
    lab.check('foreign scope denied',lab.sql(call('write','f',p,1,'bad',scope=OTHER)),'denied')
    a,b=Session(lab,'wsp-new-a'),Session(lab,'wsp-new-b')
    try:
        require(a.run('BEGIN; '+call('write','w1',p,1,'winner'))=='applied:2','winner not prepared')
        b.send(call('move','m1','a','moved',1,1))
        lab.wait_lock('wsp-new-b')
        require(a.run('COMMIT;')=='','unexpected COMMIT output')
        lab.check('subtree move observes committed child edit after lock',b.result(),'stale')
        lab.check('fresh process exact write replay',lab.sql(call('write','w1',p,1,'winner')),'applied:2')
        lab.check('changed intent refuses',lab.sql(call('write','w1',p,1,'different')),'conflict')
        lab.check('destination collision no effect',lab.sql(call('move','collision','a','ab',1,2)),'collision')
        require(a.run('BEGIN; '+call('move','m1','a','moved',1,2))=='applied:3','move not staged')
        lab.check('uncommitted tree move not visible',lab.sql(f"SELECT count(*) FROM workspace_entry WHERE workspace_id='{ROOT}' AND path='a';"),'1')
        require(a.run('ROLLBACK;')=='','unexpected ROLLBACK output')
        lab.check('rollback leaves revision and epoch unchanged',state(),'2:1')
        lab.check('rollback leaves no receipt',lab.sql(f"SELECT count(*) FROM workspace_mutation WHERE workspace_id='{ROOT}' AND operation_key='m1';"),'0')
        lab.check('fresh exact subtree move',lab.sql(call('move','m1','a','moved',1,2)),'applied:3')
        lab.check('native move remaps all paths/parents and shares stamp',lab.sql(f"SELECT string_agg(path||':'||parent_path||':'||stamp,',' ORDER BY path COLLATE \"C\") FROM workspace_entry WHERE workspace_id='{ROOT}' AND (path='moved' OR strpos(path,'moved/')=1);"),'moved::3,moved/sub:moved:3,moved/sub/人物.md:moved/sub:3')
        lab.check('prefix sibling unchanged',lab.sql(f"SELECT stamp||':'||body FROM workspace_entry WHERE workspace_id='{ROOT}' AND path='ab/keep';"),'1:sibling')
        lab.check('move retry returns original revision',lab.sql(call('move','m1','a','moved',1,2)),'applied:3')
        p='moved/sub/人物.md'
        selection=lab.sql(call('select',p,3,'ab/keep',1))
        lab.check('coherent exact selection',selection,'["winner", "sibling"]')
        lab.check('one stale stamp refuses entire selection',lab.sql(call('select',p,2,'ab/keep',1)),'stale')
        require(a.run('BEGIN; '+call('write','w2',p,3,'aborted'))=='applied:4','uncommitted write not prepared')
        lab.check('backend terminated',lab.sql("SELECT pg_terminate_backend(pid,5000) FROM pg_stat_activity WHERE application_name='wsp-new-a' AND datname=current_database();"),'t')
        lab.check('unfenced absent receipt remains unknown',lab.sql(call('recover','w2',p,3,'aborted')),'unknown')
        lab.check('rollback preserves body',lab.sql(f"SELECT body FROM workspace_entry WHERE workspace_id='{ROOT}' AND path='{p}';"),'winner')
    finally:
        a.close(); b.close()
    lab.check('third ordinary receipt',lab.sql(call('write','w2',p,3,'current')),'applied:4')
    lab.check('previous selected bytes independent of later write',selection,'["winner", "sibling"]')
    lab.check('receipt cap refuses new write',lab.sql(call('write','w3',p,4,'blocked')),'cap')
    lab.check('unsettled rotation refused',lab.sql(call('retire')),'unsettled')
    a,b=Session(lab,'wsp-fence-a'),Session(lab,'wsp-fence-b')
    try:
        require(a.run(f"BEGIN; UPDATE probe_owner SET live=false,settled=true,fence=2 WHERE scope_id='{SCOPE}';")=='','fence not staged')
        b.send(call('write','old',p,4,'late'))
        lab.wait_lock('wsp-fence-b')
        require(a.run('COMMIT;')=='','unexpected COMMIT output')
        lab.check('stale attempt denied after owner lock wait',b.result(),'denied')
    finally:
        a.close(); b.close()
    lab.check('settled original receipt recoverable',lab.sql(call('recover','w2',p,3,'current',fence=2)),'applied:4')
    lab.check('fenced absent receipt known absent',lab.sql(call('recover','absent',p,4,'no',fence=2)),'no-committed-effect')
    lab.check('settled epoch rotates',lab.sql(call('retire',fence=2)),'rotated:2')
    lab.check('rotation retains root revision and body',state(),'4:2')
    lab.check('retired receipt absence is unknown',lab.sql(call('recover','w2',p,3,'current',fence=2)),'unknown')
    lab.sql(f"UPDATE probe_owner SET live=true,settled=false,fence=3 WHERE scope_id='{SCOPE}';")
    lab.check('late epoch rejected even with current synthetic fence',lab.sql(call('write','w3',p,4,'late',fence=3)),'retired')
    lab.check('new epoch exceeds old lifetime receipt cap',lab.sql(call('write','w3',p,4,'next',fence=3,epoch=2)),'applied:5')
    lab.check('unsettled close cannot erase work',lab.sql(call('close','host-close',5,fence=3,epoch=2)),'unsettled')
    lab.sql(f"UPDATE workspace SET expires_at=clock_timestamp()+interval '3 seconds' WHERE id='{ROOT}';")
    a,b=Session(lab,'wsp-expiry-a'),Session(lab,'wsp-expiry-b')
    try:
        require(a.run(f"BEGIN; SELECT id FROM workspace WHERE id='{ROOT}' FOR UPDATE;")==ROOT,'root lock not acquired')
        b.send(call('write','late',p,5,'late',fence=3,epoch=2))
        lab.wait_lock('wsp-expiry-b')
        lab.sql(f"SELECT pg_sleep(GREATEST(0,EXTRACT(EPOCH FROM expires_at-clock_timestamp())+0.2)::double precision) FROM workspace WHERE id='{ROOT}';")
        require(a.run('COMMIT;')=='','unexpected COMMIT output')
        lab.check('expiry checked after native root lock wait',b.result(),'closed-or-expired')
    finally:
        a.close(); b.close()
    lab.check('expired unresolved root cannot be purged',lab.sql(call('purge','2000-01-01',fence=3,epoch=2)),'unsettled')
    lab.sql(f"UPDATE probe_owner SET live=false,settled=true,fence=4 WHERE scope_id='{SCOPE}';")
    lab.check('authorized close after expiry',lab.sql(call('close','host-close',5,fence=4,epoch=2)),'closed:6')
    lab.check('close exact replay',lab.sql(call('close','host-close',5,fence=4,epoch=2)),'closed:6')
    lab.check('closed root contains no working entries',lab.sql(f"SELECT count(*) FROM workspace_entry WHERE workspace_id='{ROOT}';"),'0')
    lab.check('closed metadata receipt still recoverable',lab.sql(call('recover','w3',p,4,'next',fence=4,epoch=2)),'applied:5')
    lab.check('purge before owner replay horizon held',lab.sql(call('purge','2999-01-01',fence=4,epoch=2)),'held')
    lab.check('resolved root past owner replay horizon purges',lab.sql(call('purge','2000-01-01',fence=4,epoch=2)),'purged')
    lab.check('purged receipt absence remains unknown',lab.sql(call('recover','w3',p,4,'next',fence=4,epoch=2)),'unknown')
    lab.check('foreign root untouched',lab.sql(f"SELECT body FROM workspace_entry WHERE workspace_id='{OTHER}' AND path='a';"),'other')
    print(f'{len(lab.passed)}/{len(lab.passed)} checks passed; raw SQL design specimen only; actual Drizzle/roles, true lost COMMIT ACK, full CRUD/quotas and consumer authority NOT RUN.')


if __name__ == '__main__':
    lab_module.main(exercise_fn=exercise)
