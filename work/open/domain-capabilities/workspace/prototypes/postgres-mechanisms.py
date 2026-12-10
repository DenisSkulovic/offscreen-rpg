#!/usr/bin/env python3
"""WSP-D01 E1 design-only PostgreSQL mechanism specimen, never a production migration.

Fresh, isolated, disposable Docker container using the already-local repository image.
No external database URL, image pull, port, mount, cluster, credentials, or provider.
This probes native SQL semantics, not the future TypeScript package or AuthZ integration.
"""
import argparse
import json
import os
import queue
import re
import subprocess
import threading
import time
import uuid

IMAGE = 'postgres:18.7-trixie'
DB = 'workspace_specimen'
OWNER = '11111111-1111-4111-8111-111111111111'
SCOPE = '22222222-2222-4222-8222-222222222222'
ROOT = '33333333-3333-4333-8333-333333333333'
OTHER = '44444444-4444-4444-8444-444444444444'
EXPIRED = '55555555-5555-4555-8555-555555555555'
PURGEABLE = '66666666-6666-4666-8666-666666666666'
QUOTA_OWNER = '77777777-7777-4777-8777-777777777777'
QUOTA_A = '88888888-8888-4888-8888-888888888888'
QUOTA_B = '99999999-9999-4999-8999-999999999999'

# Only the SQL mechanisms material to E1; deliberately not an installed API/schema.
DDL = r"""
CREATE TABLE workspaces (
 id uuid PRIMARY KEY, custodian_id uuid NOT NULL, scope_id uuid NOT NULL,
 expires_at timestamptz NOT NULL, closed_at timestamptz,
 revision integer NOT NULL DEFAULT 0 CHECK (revision BETWEEN 0 AND 2049),
 created_at timestamptz NOT NULL,
 CHECK(expires_at > created_at AND expires_at <= created_at + interval '168 hours')
);
CREATE TABLE workspace_entries (
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 path text COLLATE "C" NOT NULL, parent_path text COLLATE "C" NOT NULL,
 kind text NOT NULL CHECK (kind IN ('file','directory')),
 stamp integer NOT NULL CHECK (stamp BETWEEN 1 AND 2049), body text,
 PRIMARY KEY(workspace_id,path),
 CHECK((kind='file' AND body IS NOT NULL AND octet_length(body)<=262144)
       OR (kind='directory' AND body IS NULL))
);
CREATE TABLE workspace_mutations (
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 operation_key text COLLATE "C" NOT NULL CHECK (length(operation_key) BETWEEN 1 AND 128),
 fingerprint bytea NOT NULL CHECK(octet_length(fingerprint)=32),
 revision integer NOT NULL CHECK(revision BETWEEN 1 AND 2049),
 PRIMARY KEY(workspace_id,operation_key), UNIQUE(workspace_id,revision)
);
-- Fixture-only write, for a single root-level text file, with caller-supplied
-- synthetic current scope. Tests the actual owner algorithm's lock/CAS/receipt core.
CREATE FUNCTION probe_write(w uuid,c uuid,s uuid,k text,expected integer,b text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE r workspaces%ROWTYPE; old_stamp integer; f bytea; prior workspace_mutations%ROWTYPE;
        observed_at timestamptz;
BEGIN
 SELECT * INTO r FROM workspaces WHERE id=w AND custodian_id=c AND scope_id=s FOR UPDATE;
 IF NOT FOUND THEN RETURN 'not-found'; END IF;
 observed_at := clock_timestamp();
 IF observed_at >= r.expires_at + interval '24 hours' THEN RETURN 'unknown'; END IF;
 -- Unambiguous fixture hash; production contract uses versioned framed bytes.
 f := sha256(convert_to(jsonb_build_array('v1',w,'write','a.md',expected,b)::text,'UTF8'));
 SELECT * INTO prior FROM workspace_mutations WHERE workspace_id=w AND operation_key=k;
 IF FOUND THEN
   IF prior.fingerprint <> f THEN RETURN 'operation-conflict'; END IF;
   RETURN 'applied:' || prior.revision;
 END IF;
 IF r.closed_at IS NOT NULL OR observed_at >= r.expires_at THEN RETURN 'closed-or-expired'; END IF;
 SELECT stamp INTO old_stamp FROM workspace_entries WHERE workspace_id=w AND path='a.md';
 IF old_stamp IS DISTINCT FROM expected THEN RETURN 'stale'; END IF;
 IF r.revision >= 2048 THEN RETURN 'quota'; END IF;
 UPDATE workspaces SET revision=revision+1 WHERE id=w;
 INSERT INTO workspace_entries(workspace_id,path,parent_path,kind,stamp,body)
 VALUES(w,'a.md','','file',r.revision+1,b)
 ON CONFLICT (workspace_id,path) DO UPDATE SET stamp=EXCLUDED.stamp,body=EXCLUDED.body;
 INSERT INTO workspace_mutations VALUES(w,k,f,r.revision+1);
 RETURN 'applied:' || (r.revision+1);
END $$;
CREATE FUNCTION probe_recover(w uuid,c uuid,s uuid,k text,expected integer,b text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE r workspaces%ROWTYPE; prior workspace_mutations%ROWTYPE; f bytea;
BEGIN
 SELECT * INTO r FROM workspaces WHERE id=w AND custodian_id=c AND scope_id=s FOR UPDATE;
 IF NOT FOUND OR clock_timestamp() >= r.expires_at + interval '24 hours' THEN RETURN 'unknown'; END IF;
 f := sha256(convert_to(jsonb_build_array('v1',w,'write','a.md',expected,b)::text,'UTF8'));
 SELECT * INTO prior FROM workspace_mutations WHERE workspace_id=w AND operation_key=k;
 IF NOT FOUND THEN RETURN 'no-committed-effect'; END IF;
 IF prior.fingerprint <> f THEN RETURN 'operation-conflict'; END IF;
 RETURN 'applied:' || prior.revision;
END $$;
-- Absent-root quota predicate: lock custodian, then count and insert.
CREATE FUNCTION probe_create(w uuid,c uuid,s uuid)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE observed_at timestamptz;
BEGIN
 PERFORM pg_advisory_xact_lock(1465077809,hashtext(c::text));
 observed_at := clock_timestamp();
 IF (SELECT count(*) FROM workspaces WHERE custodian_id=c AND closed_at IS NULL
       AND expires_at>observed_at) >= 8 THEN RETURN 'quota'; END IF;
 INSERT INTO workspaces(id,custodian_id,scope_id,expires_at,created_at)
 VALUES(w,c,s,observed_at+interval '1 hour',observed_at);
 RETURN 'created';
END $$;
"""


def require(ok, label):
    if not ok:
        raise RuntimeError(label)


def docker(*args, timeout=30, check=True):
    return subprocess.run(['docker', *args], text=True, capture_output=True,
                          timeout=timeout, check=check)


class Lab:
    def __init__(self, cid):
        self.cid = cid
        self.passed = []

    def cmd(self, name):
        return ['docker','exec','-i','-e',f'PGAPPNAME={name}',self.cid,
                'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',DB]

    def sql(self, stmt, name='wsp-observer'):
        p = subprocess.run(self.cmd(name), input=stmt+'\n', text=True,
                           capture_output=True, timeout=15, check=True)
        return p.stdout.strip()

    def check(self, label, actual, expected):
        require(actual == expected, f'{label}: got {actual!r}, expected {expected!r}')
        self.passed.append(label)
        print('PASS:', label, flush=True)

    def wait_lock(self, name):
        deadline = time.monotonic()+8
        while time.monotonic() < deadline:
            if self.sql("SELECT count(*) FROM pg_stat_activity WHERE application_name="
                        f"'{name}' AND wait_event_type='Lock';") == '1':
                return
            time.sleep(.1)
        raise RuntimeError(f'expected native lock wait not observed: {name}')

    def write(self, key, expected, body, root=ROOT, scope=SCOPE):
        stamp = 'NULL' if expected is None else str(expected)
        return f"SELECT probe_write('{root}','{OWNER}','{scope}','{key}',{stamp},'{body}');"

    def recover(self, key, expected, body, root=ROOT, scope=SCOPE):
        stamp = 'NULL' if expected is None else str(expected)
        return f"SELECT probe_recover('{root}','{OWNER}','{scope}','{key}',{stamp},'{body}');"


class Session:
    """One disposable psql session; explicit marker separates complete commands."""
    def __init__(self, lab, name):
        self.proc = subprocess.Popen(lab.cmd(name), stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                     stderr=subprocess.STDOUT, text=True, bufsize=1)
        self.lines = queue.Queue()
        self.thread = threading.Thread(target=self._read, daemon=True)
        self.thread.start()
        self.marker = None

    def _read(self):
        for line in self.proc.stdout:
            self.lines.put(line.rstrip('\n'))
        self.lines.put(None)

    def send(self, sql):
        require(self.marker is None, 'session still has an outstanding command')
        self.marker = '__wsp_' + uuid.uuid4().hex
        self.proc.stdin.write(sql + '\n\\echo ' + self.marker + '\n')
        self.proc.stdin.flush()

    def result(self):
        out = []
        deadline = time.monotonic()+15
        while True:
            line = self.lines.get(timeout=max(.01,deadline-time.monotonic()))
            require(line is not None, f'psql exited: {out!r}')
            if line == self.marker:
                self.marker = None
                return '\n'.join(out).strip()
            out.append(line)

    def run(self, sql):
        self.send(sql)
        return self.result()

    def close(self):
        if self.proc.poll() is None:
            try:
                self.proc.stdin.close()
            except BrokenPipeError:
                pass
            try:
                self.proc.wait(timeout=2)
            except subprocess.TimeoutExpired:
                self.proc.kill(); self.proc.wait(timeout=2)
        self.thread.join(timeout=2)


def exercise(lab):
    print('PostgreSQL:', lab.sql('SHOW server_version;'), flush=True)
    require(lab.sql("SELECT current_database() || ':' || current_setting('server_encoding');") == DB+':UTF8', 'wrong disposable database/encoding')
    lab.sql(DDL)
    lab.sql(f"INSERT INTO workspaces(id,custodian_id,scope_id,expires_at,created_at) VALUES"
            f"('{ROOT}','{OWNER}','{SCOPE}',clock_timestamp()+interval '1 hour',clock_timestamp()),"
            f"('{OTHER}','{OWNER}','{OTHER}',clock_timestamp()+interval '1 hour',clock_timestamp()),"
            f"('{EXPIRED}','{OWNER}','{SCOPE}',clock_timestamp()-interval '1 minute',clock_timestamp()-interval '1 hour'),"
            f"('{PURGEABLE}','{OWNER}','{SCOPE}',clock_timestamp()-interval '25 hours',clock_timestamp()-interval '26 hours');")
    lab.check('create only', lab.sql(lab.write('turn:e1',None,'initial')), 'applied:1')
    lab.check('foreign scope concealed', lab.sql(lab.write('turn:e2',1,'foreign',scope=OTHER)), 'not-found')
    lab.check('same path different root isolated',lab.sql(lab.write('turn:e1',None,'other',root=OTHER,scope=OTHER)),'applied:1')
    a,b = Session(lab,'wsp-a'),Session(lab,'wsp-b')
    try:
        require(a.run('BEGIN; '+lab.write('turn:e2',1,'winner'))=='applied:2','winner not prepared')
        b.send(lab.write('turn:e3',1,'loser'))
        lab.wait_lock('wsp-b')
        require(a.run('COMMIT;')=='','unexpected COMMIT output')
        lab.check('two native connections: one CAS winner',b.result(),'stale')
        lab.check('replay after acknowledged commit from fresh process',lab.sql(lab.write('turn:e2',1,'winner')),'applied:2')
        lab.check('same key changed intent refused',lab.sql(lab.write('turn:e2',1,'changed')),'operation-conflict')
        require(a.run('BEGIN; '+lab.write('turn:e4',2,'aborted'))=='applied:3','uncommitted write not prepared')
        # Terminate only this test's named backend in this newly created DB.
        lab.check('backend terminated',lab.sql("SELECT pg_terminate_backend(pid,5000) FROM pg_stat_activity WHERE application_name='wsp-a' AND datname=current_database();"),'t')
        lab.check('rollback after backend loss: no receipt',lab.sql(lab.recover('turn:e4',2,'aborted')),'no-committed-effect')
        lab.check('rollback after backend loss: body unchanged',lab.sql(f"SELECT body FROM workspace_entries WHERE workspace_id='{ROOT}' AND path='a.md';"),'winner')
    finally:
        a.close(); b.close()
    # Both contenders target a previously absent root; seven active roots already exist.
    lab.sql(f"INSERT INTO workspaces(id,custodian_id,scope_id,expires_at,created_at) "
            f"SELECT ('aaaaaaaa-aaaa-4aaa-8aaa-'||lpad(i::text,12,'0'))::uuid,'{QUOTA_OWNER}','{SCOPE}',"
            "clock_timestamp()+interval '1 hour',clock_timestamp() FROM generate_series(1,7) AS i;")
    a,b=Session(lab,'wsp-quota-a'),Session(lab,'wsp-quota-b')
    try:
        require(a.run(f"BEGIN; SELECT probe_create('{QUOTA_A}','{QUOTA_OWNER}','{SCOPE}');")=='created','quota winner not prepared')
        b.send(f"SELECT probe_create('{QUOTA_B}','{QUOTA_OWNER}','{SCOPE}');")
        lab.wait_lock('wsp-quota-b')
        require(a.run('COMMIT;')=='','unexpected COMMIT output')
        lab.check('custodian lock serializes absent-root quota',b.result(),'quota')
        lab.check('exactly eight active roots',lab.sql(f"SELECT count(*) FROM workspaces WHERE custodian_id='{QUOTA_OWNER}';"),'8')
    finally:
        a.close(); b.close()
    # Expiry must be checked after the contended root lock, not at transaction start.
    a,b=Session(lab,'wsp-expiry-a'),Session(lab,'wsp-expiry-b')
    try:
        lab.sql(f"UPDATE workspaces SET expires_at=clock_timestamp()+interval '5 seconds' WHERE id='{EXPIRED}';")
        require(a.run(f"BEGIN; SELECT id FROM workspaces WHERE id='{EXPIRED}' FOR UPDATE;")==EXPIRED,'expiry lock not acquired')
        b.send(lab.write('turn:e1',None,'late',root=EXPIRED))
        lab.wait_lock('wsp-expiry-b')
        require(lab.sql(f"SELECT clock_timestamp()<expires_at FROM workspaces WHERE id='{EXPIRED}';")=='t','test did not begin before expiry')
        lab.sql(f"SELECT pg_sleep(GREATEST(0,EXTRACT(EPOCH FROM expires_at-clock_timestamp())+0.2)::double precision) FROM workspaces WHERE id='{EXPIRED}';")
        require(a.run('COMMIT;')=='','unexpected COMMIT output')
        lab.check('expired while blocked: new write refused',b.result(),'closed-or-expired')
    finally:
        a.close(); b.close()
    lab.check('identical retry after proven rollback',lab.sql(lab.write('turn:e4',2,'replacement')),'applied:3')
    lab.check('receipt survives later overwrite',lab.sql(lab.recover('turn:e2',1,'winner')),'applied:2')
    # Closed/expired readback has metadata only. Expiry is synthetic fixture state.
    lab.sql(f"UPDATE workspaces SET expires_at=clock_timestamp()-interval '1 minute', created_at=clock_timestamp()-interval '1 hour',closed_at=clock_timestamp() WHERE id='{ROOT}';")
    lab.check('expired mutation refused',lab.sql(lab.write('turn:e5',3,'late')),'closed-or-expired')
    lab.check('expired receipt recoverable without body',lab.sql(lab.recover('turn:e4',2,'replacement')),'applied:3')
    lab.check('recovery changed intent refused',lab.sql(lab.recover('turn:e4',2,'different')),'operation-conflict')
    lab.check('foreign recovery does not prove absence',lab.sql(lab.recover('turn:e4',2,'replacement',scope=OTHER)),'unknown')
    lab.check('expired beyond replay horizon unknown',lab.sql(lab.recover('turn:e1',None,'initial',root=PURGEABLE)),'unknown')
    lab.check('bounded cleanup excludes retained roots',lab.sql(f"WITH picked AS (SELECT id FROM workspaces WHERE custodian_id='{OWNER}' AND expires_at+interval '24 hours' <= clock_timestamp() ORDER BY id LIMIT 4 FOR UPDATE), removed AS (DELETE FROM workspaces USING picked WHERE workspaces.id=picked.id RETURNING workspaces.id) SELECT count(*) FROM removed;"),'1')
    lab.check('purged recovery is unknown',lab.sql(lab.recover('turn:e1',None,'initial',root=PURGEABLE)),'unknown')
    lab.check('unrelated root untouched',lab.sql(f"SELECT body FROM workspace_entries WHERE workspace_id='{OTHER}' AND path='a.md';"),'other')
    print(f'{len(lab.passed)}/{len(lab.passed)} checks passed; raw SQL specimen only. True lost-COMMIT-ACK wire fault, actual roles, Drizzle, external owner fence and full CRUD NOT RUN.')


def main(exercise_fn=exercise):
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--run', action='store_true', required=True, help='explicitly authorize a new disposable local container only')
    ap.parse_args()
    require(not any(os.environ.get(k) for k in ('DOCKER_HOST','DOCKER_CONTEXT','DOCKER_TLS_VERIFY','DOCKER_CERT_PATH')), 'Docker endpoint override; refuse')
    context=docker('context','show').stdout.strip()
    endpoint=json.loads(docker('context','inspect',context).stdout)[0]['Endpoints']['docker']['Host']
    # WSL may invoke the Windows Docker Desktop CLI. Its two local named
    # pipes are local transport too; never permit TCP/SSH or arbitrary pipes.
    require(endpoint.startswith('unix://') or endpoint in (
        'npipe:////./pipe/docker_engine',
        'npipe:////./pipe/dockerDesktopLinuxEngine',
    ), 'local Unix socket or Docker Desktop named pipe required')
    require(docker('info', '--format', '{{.OSType}}').stdout.strip() == 'linux',
            'Linux Docker engine required')
    image_id=docker('image','inspect','--format','{{.Id}}',IMAGE).stdout.strip()
    require(re.fullmatch(r'sha256:[0-9a-f]{64}',image_id) is not None,'cached pinned image unavailable')
    name='wsp-d01-specimen-'+uuid.uuid4().hex
    cid=None
    try:
        cid=docker('create','--pull','never','--name',name,'--label','offscreen.design=WSP-D01',
                   '--network','none','--memory','512m','--pids-limit','128',
                   '--tmpfs','/var/lib/postgresql:rw,size=256m',
                   '-e','POSTGRES_HOST_AUTH_METHOD=trust','-e',f'POSTGRES_DB={DB}',
                   image_id,'postgres','-c','listen_addresses=','-c','shared_buffers=32MB',
                   '-c','max_connections=16').stdout.strip()
        require(re.fullmatch(r'[0-9a-f]{64}',cid) is not None,'invalid created container ID')
        print('Owned disposable container:',cid,'image:',image_id,flush=True)
        docker('start',cid)
        deadline=time.monotonic()+45
        while time.monotonic()<deadline:
            # Docker image init temporarily starts PG. Wait for the final postgres PID 1.
            p=docker('exec',cid,'sh','-c','test "$(cat /proc/1/comm)" = postgres && pg_isready -q -U postgres -d workspace_specimen',check=False,timeout=5)
            if p.returncode==0: break
            time.sleep(.25)
        else: raise RuntimeError('disposable postgres not ready')
        exercise_fn(Lab(cid))
    finally:
        if cid and re.fullmatch(r'[0-9a-f]{64}',cid):
            docker('rm','-f','-v',cid,timeout=30)
            print('Owned disposable container removed:',cid,flush=True)


if __name__=='__main__':
    main()
