"""D04 design specimen: restartable SQL-only preparation and exact recovery custody.
Serial SQLite with real transactions in a temporary file; NOT production schema,
concurrent PostgreSQL, actual D02/D06, D01 storage, authentication or HTTP proof.
"""
import hashlib
import json
import sqlite3
import tempfile
import unittest
import uuid
from contextlib import contextmanager
from pathlib import Path


def canonical(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'))


def digest(value):
    return hashlib.sha256(value.encode('utf-8')).hexdigest()


class Refusal(Exception):
    pass


class LostAck(Exception):
    pass


class Fixture:
    def __init__(self, path):
        self.db = sqlite3.connect(path, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.execute('PRAGMA foreign_keys=ON')
        self.tokens = set()  # process-local, never reconstituted from durable permit row
        self.closed = False
        self.host_id = str(uuid.uuid4())

    def seed(self):
        self.db.executescript('''
        CREATE TABLE permission(owner TEXT PRIMARY KEY,epoch INT NOT NULL,enabled INT NOT NULL);
        INSERT INTO permission VALUES ('a',1,1),('b',1,1);
        CREATE TABLE operation(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES permission,
          key TEXT NOT NULL,epoch INT NOT NULL,request TEXT NOT NULL,sha TEXT NOT NULL,
          campaign TEXT NOT NULL UNIQUE,scene TEXT NOT NULL UNIQUE,phase TEXT NOT NULL,
          version INT NOT NULL DEFAULT 1,obstruction TEXT,result TEXT,UNIQUE(owner,key));
        CREATE TABLE prep(op TEXT PRIMARY KEY REFERENCES operation,bytes TEXT NOT NULL,sha TEXT NOT NULL);
        CREATE TABLE campaign(id TEXT PRIMARY KEY,op TEXT UNIQUE REFERENCES operation,head TEXT);
        CREATE TABLE custody(op TEXT PRIMARY KEY REFERENCES operation,run TEXT,unsettled INT NOT NULL DEFAULT 0,
          result TEXT,permit TEXT,gen INT NOT NULL DEFAULT 0,permit_version INT,expires INT,status TEXT,permit_host TEXT);
        CREATE TABLE notice(op TEXT PRIMARY KEY REFERENCES operation);
        CREATE TABLE root(op TEXT PRIMARY KEY REFERENCES operation,ref TEXT NOT NULL);
        CREATE TABLE scene(id TEXT PRIMARY KEY,op TEXT UNIQUE REFERENCES operation,root TEXT NOT NULL);
        ''')

    @contextmanager
    def tx(self):
        self.db.execute('BEGIN IMMEDIATE')
        try:
            yield
            self.db.execute('COMMIT')
        except BaseException:
            if self.db.in_transaction:
                self.db.execute('ROLLBACK')
            raise

    def row(self, sql, *args):
        return self.db.execute(sql, args).fetchone()

    def op(self, op):
        r = self.row('SELECT * FROM operation WHERE id=?', op)
        if r is None or digest(r['request']) != r['sha']:
            raise Refusal('missing/corrupt')
        return r

    def current(self, r, captured=True):
        p = self.row('SELECT * FROM permission WHERE owner=?', r['owner'])
        if p is None or not p['enabled'] or (captured and p['epoch'] != r['epoch']):
            raise Refusal('authority')

    def reserve(self, owner, key, prompt, op, campaign, scene, lost=False):
        raw = canonical(['opening', prompt])
        with self.tx():
            p = self.row('SELECT * FROM permission WHERE owner=?', owner)
            if not p or not p['enabled']:
                raise Refusal('authority')
            old = self.row('SELECT id FROM operation WHERE owner=? AND key=?', owner, key)
            if old:
                r = self.op(old['id'])
                if r['request'] != raw or r['sha'] != digest(raw):
                    raise Refusal('changed')
                return r['id']  # read only, no wake
            self.db.execute('INSERT INTO operation(id,owner,key,epoch,request,sha,campaign,scene,phase) VALUES (?,?,?,?,?,?,?,?,?)',
                            (op, owner, key, p['epoch'], raw, digest(raw), campaign, scene, 'preparing'))
        if lost:
            raise LostAck()
        return op

    def discover(self, owner, key):
        p = self.row('SELECT * FROM permission WHERE owner=?', owner)
        if not p or not p['enabled']:
            raise Refusal('authority')
        r = self.row('SELECT id FROM operation WHERE owner=? AND key=?', owner, key)
        return None if r is None else self.op(r['id'])

    def prepare(self, op, lost=False, fail=False):
        with self.tx():
            r = self.op(op)
            self.current(r)
            if r['phase'] != 'preparing' or r['obstruction']:
                raise Refusal('phase')
            raw = canonical(['fixture-prep', op, r['sha'], r['campaign'], r['scene'], json.loads(r['request'])])
            old = self.row('SELECT * FROM prep WHERE op=?', op)
            if old:
                if old['bytes'] != raw or old['sha'] != digest(raw):
                    raise Refusal('crossed prep')
            else:
                self.db.execute('INSERT INTO prep VALUES(?,?,?)', (op, raw, digest(raw)))
            if fail:
                raise Refusal('rollback')
        if lost:
            raise LostAck()
        return digest(raw)

    def admit(self, op, ref, fail=False, lost=False):
        with self.tx():
            r = self.op(op)
            self.current(r)
            p = self.row('SELECT * FROM prep WHERE op=?', op)
            if not p or p['sha'] != ref or digest(p['bytes']) != ref:
                raise Refusal('prep')
            if r['phase'] != 'preparing':
                return r['phase']  # trusted historical observation, no mutation
            if r['obstruction']:
                raise Refusal('obstructed')
            self.db.execute('INSERT INTO campaign VALUES(?,?,NULL)', (r['campaign'], op))
            self.db.execute('INSERT INTO custody(op) VALUES(?)', (op,))
            self.db.execute('INSERT INTO notice VALUES(?)', (op,))
            self.db.execute("UPDATE operation SET phase='admitted',version=version+1 WHERE id=?", (op,))
            if fail:
                raise Refusal('rollback')
        if lost:
            raise LostAck()
        return 'admitted'

    def complete(self, op, result, unsettled=False):
        with self.tx():
            r = self.op(op)
            self.current(r)
            if r['phase'] != 'admitted' or r['obstruction']:
                raise Refusal('phase')
            self.db.execute("UPDATE custody SET run='fixture-run',unsettled=? WHERE op=?", (int(unsettled), op))
            self.db.execute("UPDATE operation SET phase='running',version=version+1 WHERE id=?", (op,))
            if not unsettled:
                self.db.execute('UPDATE custody SET result=? WHERE op=?', (result, op))
                self.db.execute("UPDATE operation SET phase='result-ready',result=?,version=version+1 WHERE id=?", (result, op))

    def hold(self, op):
        with self.tx():
            r = self.op(op)
            if r['phase'] not in ('running', 'result-ready') or r['obstruction']:
                raise Refusal('phase')
            self.db.execute("UPDATE operation SET obstruction='held',version=version+1 WHERE id=?", (op,))

    def reserve_recovery(self, op, permit, now, lost=False):
        with self.tx():
            r = self.op(op)
            self.current(r)
            c = self.row('SELECT * FROM custody WHERE op=?', op)
            if r['phase'] != 'result-ready' or not r['obstruction'] or c['unsettled'] or not c['result'] or c['status'] in ('reserved','consumed') or c['gen'] >= 2:
                raise Refusal('recovery ineligible')
            self.db.execute("UPDATE custody SET permit=?,gen=gen+1,permit_version=?,expires=?,status='reserved',permit_host=? WHERE op=?", (permit,r['version'],now+30,self.host_id,op))
        if lost:
            raise LostAck()
        token = object()
        self.tokens.add((token,op,permit))
        return token

    def retire(self, op, permit, stopped_host):
        # The harness can verify its previously closed Fixture object; this is only
        # a process-local specimen, NOT real stopped-executor attestation.
        if not stopped_host.closed:
            raise Refusal('host alive')
        with self.tx():
            c = self.row('SELECT * FROM custody WHERE op=?', op)
            if not c or c['status'] != 'reserved' or c['permit'] != permit or c['permit_host'] != stopped_host.host_id:
                raise Refusal('permit')
            self.db.execute("UPDATE custody SET status='retired' WHERE op=?", (op,))

    def publish_recovery(self, op, result, permit, token, now, fail=False, lost=False):
        # Closed recovery entrypoint, no public API; token only from this instance.
        local = (token,op,permit) in self.tokens
        if local:
            self.tokens.remove((token,op,permit))
        with self.tx():
            r = self.op(op)
            self.current(r)
            c = self.row('SELECT * FROM custody WHERE op=?', op)
            if not c or not c['result'] or result != c['result'] or result != r['result']:
                raise Refusal('result')
            if r['phase'] == 'published':
                return r['scene']  # closed authentic entrypoint, no fresh permit needed
            if not local or r['phase'] != 'result-ready' or not r['obstruction'] or c['unsettled'] or c['permit'] != permit or c['permit_host'] != self.host_id or c['status'] != 'reserved' or c['permit_version'] != r['version'] or now >= c['expires']:
                raise Refusal('permit')
            self.db.execute('INSERT INTO root VALUES(?,?)',(op,'root:'+result))
            self.db.execute('INSERT INTO scene VALUES(?,?,?)',(r['scene'],op,'root:'+result))
            self.db.execute('UPDATE campaign SET head=? WHERE id=?',(r['scene'],r['campaign']))
            self.db.execute("UPDATE operation SET phase='published',obstruction=NULL,version=version+1 WHERE id=?",(op,))
            self.db.execute("UPDATE custody SET status='consumed' WHERE op=?",(op,))
            if fail:
                raise Refusal('rollback')
        if lost:
            raise LostAck()
        return r['scene']

    def count(self, table):
        return self.db.execute('SELECT count(*) FROM '+table).fetchone()[0]

    def close(self):
        self.tokens.clear()
        self.db.close()
        self.closed = True


class CustodyTests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.path = Path(self.dir.name)/'fixture.db'
        self.f = Fixture(self.path)
        self.f.seed()

    def tearDown(self):
        self.f.close()
        self.dir.cleanup()

    def restart(self):
        old = self.f
        old.close()
        self.f = Fixture(self.path)
        return old

    def reserve(self, lost=False):
        return self.f.reserve('a','key','a'+'\x00'*23999,'op','campaign','scene',lost=lost)

    def ready(self):
        self.reserve()
        ref = self.f.prepare('op')
        self.f.admit('op',ref)
        self.f.complete('op','saved')
        self.f.hold('op')

    def test_reservation_ack_loss_discovered_not_replayed(self):
        with self.assertRaises(LostAck): self.reserve(lost=True)
        self.restart()
        r = self.f.discover('a','key')
        self.assertEqual((r['id'],r['version']),('op',1))
        self.assertIsNone(self.f.discover('b','key'))
        self.assertEqual(self.f.reserve('a','key','a'+'\x00'*23999,'new','newc','news'),'op')
        self.assertEqual([self.f.count(t) for t in ('operation','prep','campaign','notice')],[1,0,0,0])
        self.assertEqual(len(json.loads(r['request'])[1]),24000)

    def test_verified_preparation_survives_restart_and_no_new_ids(self):
        self.reserve()
        with self.assertRaises(LostAck): self.f.prepare('op',lost=True)
        self.restart()
        ref = self.f.prepare('op')
        self.assertEqual(self.f.count('prep'),1)
        self.assertEqual(self.f.op('op')['version'],1)
        self.assertEqual(self.f.count('campaign'),0)
        self.f.admit('op',ref)
        self.assertEqual(self.f.count('notice'),1)

    def test_preparation_rollback_safe_sql_only_repeat(self):
        self.reserve()
        with self.assertRaises(Refusal): self.f.prepare('op',fail=True)
        self.assertEqual(self.f.count('prep'),0)
        self.restart()
        self.f.admit('op',self.f.prepare('op'))
        self.assertEqual(self.f.count('notice'),1)

    def test_admission_atomicity_and_unknown_ack(self):
        self.reserve(); ref=self.f.prepare('op')
        with self.assertRaises(Refusal): self.f.admit('op',ref,fail=True)
        self.assertEqual([self.f.count(t) for t in ('prep','campaign','custody','notice')],[1,0,0,0])
        with self.assertRaises(LostAck): self.f.admit('op',ref,lost=True)
        self.restart()
        self.assertEqual(self.f.admit('op',ref),'admitted')
        self.assertEqual([self.f.count(t) for t in ('prep','campaign','custody','notice')],[1,1,1,1])

    def test_regrant_does_not_restore_original_epoch(self):
        self.reserve(); ref=self.f.prepare('op')
        self.f.db.execute("UPDATE permission SET enabled=0,epoch=2 WHERE owner='a'")
        self.f.db.execute("UPDATE permission SET enabled=1,epoch=3 WHERE owner='a'")
        self.assertEqual(self.f.discover('a','key')['id'],'op')
        with self.assertRaises(Refusal): self.f.admit('op',ref)
        self.assertEqual(self.f.count('notice'),0)

    def test_unsettled_cannot_reserve_publication_recovery(self):
        self.reserve(); self.f.admit('op',self.f.prepare('op'))
        self.f.complete('op','saved',unsettled=True);self.f.hold('op')
        with self.assertRaises(Refusal): self.f.reserve_recovery('op','p',0)
        self.assertEqual(self.f.count('scene'),0)

    def test_unknown_permit_no_local_capability_and_retirement(self):
        self.ready()
        with self.assertRaises(LostAck): self.f.reserve_recovery('op','p1',0,lost=True)
        with self.assertRaises(Refusal): self.f.publish_recovery('op','saved','p1',object(),1)
        with self.assertRaises(Refusal): self.f.retire('op','p1',self.f)
        old=self.restart(); self.f.retire('op','p1',old)
        t=self.f.reserve_recovery('op','p2',2)
        self.assertEqual(self.f.publish_recovery('op','saved','p2',t,3),'scene')

    def test_unrelated_stopped_host_cannot_retire_permit(self):
        self.ready(); t=self.f.reserve_recovery('op','p1',0)
        stranger=Fixture(self.path); stranger.close()
        with self.assertRaises(Refusal): self.f.retire('op','p1',stranger)
        self.assertEqual(self.f.row("SELECT status FROM custody WHERE op='op'")[0],'reserved')
        self.assertEqual(self.f.publish_recovery('op','saved','p1',t,1),'scene')

    def test_rollback_burns_local_permit_and_preserves_no_publication(self):
        self.ready(); t=self.f.reserve_recovery('op','p1',0)
        with self.assertRaises(Refusal): self.f.publish_recovery('op','saved','p1',t,1,fail=True)
        self.assertEqual([self.f.count(x) for x in ('root','scene')],[0,0])
        self.assertEqual(self.f.row("SELECT status FROM custody WHERE op='op'")[0],'reserved')
        with self.assertRaises(Refusal): self.f.publish_recovery('op','saved','p1',t,2)
        old=self.restart(); self.f.retire('op','p1',old)
        t2=self.f.reserve_recovery('op','p2',3)
        self.assertEqual(self.f.publish_recovery('op','saved','p2',t2,4),'scene')

    def test_expired_or_crossed_result_no_publication(self):
        self.ready(); t=self.f.reserve_recovery('op','p1',0)
        with self.assertRaises(Refusal): self.f.publish_recovery('op','saved','p1',t,30)
        self.assertEqual(self.f.count('scene'),0)
        old=self.restart(); self.f.retire('op','p1',old)
        t2=self.f.reserve_recovery('op','p2',31)
        with self.assertRaises(Refusal): self.f.publish_recovery('op','other','p2',t2,32)
        self.assertEqual(self.f.count('scene'),0)

    def test_publication_ack_loss_historical_replay_and_revocation(self):
        self.ready(); t=self.f.reserve_recovery('op','p',0)
        with self.assertRaises(LostAck): self.f.publish_recovery('op','saved','p',t,1,lost=True)
        v=self.f.op('op')['version'];self.restart()
        self.assertEqual(self.f.publish_recovery('op','saved','p',object(),100),'scene')
        self.assertEqual(self.f.op('op')['version'],v)
        self.assertEqual([self.f.count(x) for x in ('root','scene','notice')],[1,1,1])
        self.f.db.execute("UPDATE permission SET enabled=1,epoch=2 WHERE owner='a'")
        with self.assertRaises(Refusal): self.f.publish_recovery('op','saved','p',object(),101)
        self.assertEqual(self.f.discover('a','key')['phase'],'published')


if __name__ == '__main__':
    unittest.main(verbosity=2)
