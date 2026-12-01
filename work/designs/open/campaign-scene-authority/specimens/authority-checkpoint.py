"""D04 convergence specimen: serial SQLite schedules, not production schema or PG proof.

Uses synthetic identifiers, compact Python JSON and a fake SQL-backed counterpart.
No network, user data, imports from production, actual grant service or native execution.
"""

import hashlib
import json
import sqlite3
import unittest
from contextlib import contextmanager


class Refusal(Exception):
    pass


def commitment(value):
    # Python framing is a specimen only; production codec must use exact JS framing.
    raw = json.dumps(value, ensure_ascii=False, separators=(',', ':'))
    return raw, hashlib.sha256(raw.encode('utf-8')).hexdigest()


class Lab:
    def __init__(self):
        self.db = sqlite3.connect(':memory:', isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.executescript('''
            PRAGMA foreign_keys=ON;
            CREATE TABLE permission(owner TEXT PRIMARY KEY, enabled INTEGER, epoch INTEGER);
            INSERT INTO permission VALUES ('a',1,1),('b',1,1);
            CREATE TABLE campaign(id TEXT PRIMARY KEY, owner TEXT NOT NULL, head INTEGER NOT NULL,
                active TEXT, UNIQUE(owner,id));
            CREATE TABLE operation(id TEXT PRIMARY KEY, owner TEXT NOT NULL, key TEXT NOT NULL,
                kind TEXT NOT NULL, reserved_campaign TEXT NOT NULL, campaign TEXT,
                mission TEXT NOT NULL UNIQUE, reserved_scene TEXT NOT NULL UNIQUE,
                base INTEGER NOT NULL, request TEXT NOT NULL, digest TEXT NOT NULL,
                epoch INTEGER NOT NULL, phase TEXT NOT NULL, obstruction TEXT,
                version INTEGER NOT NULL, prepared TEXT, result TEXT, published_scene TEXT,
                UNIQUE(owner,key), UNIQUE(campaign,base),
                FOREIGN KEY(owner,campaign) REFERENCES campaign(owner,id),
                CHECK(campaign IS NULL OR campaign=reserved_campaign),
                CHECK(kind='opening' OR (kind='decision' AND campaign IS NOT NULL AND base>0)),
                CHECK(kind!='opening' OR base=0));
            CREATE TABLE notice(id TEXT PRIMARY KEY REFERENCES operation(id));
            CREATE TABLE stage(operation TEXT PRIMARY KEY REFERENCES operation(id));
            CREATE TABLE fixture_root(id TEXT PRIMARY KEY, operation TEXT UNIQUE REFERENCES operation(id),
                campaign TEXT NOT NULL REFERENCES campaign(id), parent TEXT, passage TEXT NOT NULL);
            CREATE TABLE scene(id TEXT PRIMARY KEY, campaign TEXT NOT NULL REFERENCES campaign(id),
                sequence INTEGER NOT NULL, operation TEXT UNIQUE REFERENCES operation(id),
                root TEXT UNIQUE REFERENCES fixture_root(id), offer TEXT, choice TEXT,
                UNIQUE(campaign,sequence));
        ''')
        self.serial = 0

    @contextmanager
    def tx(self):
        self.db.execute('BEGIN IMMEDIATE')
        try:
            yield
            self.db.execute('COMMIT')
        except BaseException:
            self.db.execute('ROLLBACK')
            raise

    def id(self, prefix):
        self.serial += 1
        return f'{prefix}{self.serial}'

    def one(self, sql, args=()):
        return self.db.execute(sql, args).fetchone()

    def count(self, table):
        return self.one(f'SELECT count(*) AS n FROM {table}')['n']

    def grant(self, owner, captured=None):
        p = self.one('SELECT * FROM permission WHERE owner=?', (owner,))
        if p is None or not p['enabled'] or (captured is not None and p['epoch'] != captured):
            raise Refusal('denied')
        return p['epoch']

    def op(self, owner, key):
        self.grant(owner)
        return self.one('SELECT * FROM operation WHERE owner=? AND key=?', (owner, key))

    def receipt(self, owner, key):
        o = self.op(owner, key)
        if o is None:
            return None
        state = o['obstruction'] or {'opening-preparing':'preparing', 'result-ready':'running'}.get(o['phase'], o['phase'])
        return (o['key'], o['kind'], o['reserved_campaign'], state, o['version'], o['published_scene'])

    def replay(self, owner, key, req):
        o = self.op(owner, key)
        if o is not None:
            if (o['request'], o['digest']) != commitment(req):
                raise Refusal('key-conflict')
            return self.receipt(owner, key)
        return None

    def insert(self, owner, key, kind, campaign, base, req, *, associated):
        oid, mid, sid = self.id('o'), self.id('m'), self.id('s')
        raw, digest = commitment(req)
        self.db.execute('''INSERT INTO operation(id,owner,key,kind,reserved_campaign,campaign,mission,
            reserved_scene,base,request,digest,epoch,phase,version) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,1)''',
            (oid, owner, key, kind, campaign, campaign if associated else None, mid, sid, base,
             raw, digest, self.grant(owner), 'admitted' if associated else 'opening-preparing'))
        return oid

    def start(self, owner, key, text):
        if not text.strip() or len(text.encode('utf-16-le')) // 2 > 24000:
            raise Refusal('input')
        req = ['opening', text]
        with self.tx():
            prior = self.replay(owner, key, req)
            if prior is not None:
                return prior
            self.insert(owner, key, 'opening', self.id('c'), 0, req, associated=False)
        return self.receipt(owner, key)

    def prepare(self, owner, key):
        # Synthetic counterpart records one exact prepared identity only after reservation.
        with self.tx():
            o = self.op(owner, key)
            if o is None or o['phase'] != 'opening-preparing' or o['obstruction']:
                raise Refusal('ineligible')
            self.grant(owner, o['epoch'])
            ref = 'prep:' + o['digest'] + ':' + o['id']
            if o['prepared'] is not None and o['prepared'] != ref:
                raise Refusal('crossed')
            self.db.execute('UPDATE operation SET prepared=? WHERE id=?', (ref, o['id']))
        return ref

    def admit_opening(self, owner, key, prepared, *, fail=False):
        with self.tx():
            o = self.op(owner, key)
            if o is None or o['phase'] != 'opening-preparing' or o['obstruction']:
                raise Refusal('ineligible')
            self.grant(owner, o['epoch'])
            if o['prepared'] is None or prepared != o['prepared']:
                raise Refusal('crossed')
            c = o['reserved_campaign']
            self.db.execute('INSERT INTO campaign VALUES (?,?,0,?)', (c, owner, o['id']))
            self.db.execute("UPDATE operation SET campaign=?,phase='admitted',version=version+1 WHERE id=?", (c, o['id']))
            self.db.execute('INSERT INTO stage VALUES (?)', (o['id'],))
            self.db.execute('INSERT INTO notice VALUES (?)', (o['id'],))
            if fail:
                raise Refusal('late-admission-failure')
        return self.receipt(owner, key)

    def choose(self, owner, key, campaign, base, scene, offer, choice):
        req = ['decision', campaign, base, scene, offer, choice]
        with self.tx():
            prior = self.replay(owner, key, req)
            if prior is not None:
                return prior
            c = self.one('SELECT * FROM campaign WHERE id=? AND owner=?', (campaign, owner))
            if c is None:
                raise Refusal('absent')
            s = self.one('SELECT * FROM scene WHERE campaign=? AND sequence=?', (campaign, base))
            if c['head'] != base or c['active'] is not None or s is None or (s['id'],s['offer'],s['choice']) != (scene,offer,choice):
                raise Refusal('stale')
            oid = self.insert(owner, key, 'decision', campaign, base, req, associated=True)
            self.db.execute('UPDATE campaign SET active=? WHERE id=?', (oid,campaign))
            self.db.execute('INSERT INTO stage VALUES (?)', (oid,))
            self.db.execute('INSERT INTO notice VALUES (?)', (oid,))
        return self.receipt(owner,key)

    def bound(self, owner, key, phase):
        o = self.op(owner,key)
        if o is None or o['phase'] != phase or o['obstruction']:
            raise Refusal('phase')
        self.grant(owner,o['epoch'])
        c = self.one('SELECT * FROM campaign WHERE id=? AND owner=?', (o['campaign'],owner))
        if c is None or c['active'] != o['id'] or c['head'] != o['base']:
            raise Refusal('frontier')
        return o

    def running(self, owner,key):
        with self.tx():
            o = self.bound(owner,key,'admitted')
            self.db.execute("UPDATE operation SET phase='running',version=version+1 WHERE id=?", (o['id'],))

    def save_result(self, owner,key,body):
        with self.tx():
            o = self.bound(owner,key,'running')
            result = commitment(['fixture-result',o['id'],o['mission'],o['reserved_scene'],body])[1]
            self.db.execute("UPDATE operation SET phase='result-ready',result=?,version=version+1 WHERE id=?", (result,o['id']))
        return result

    def hold(self, owner,key,expected_version):
        with self.tx():
            o = self.op(owner,key)
            if o is None or o['phase'] not in ('running','result-ready') or o['version'] != expected_version:
                raise Refusal('phase-or-cas')
            self.db.execute("UPDATE operation SET obstruction='held',version=version+1 WHERE id=?", (o['id'],))

    def recovery(self, owner,key,result):
        # In-process fixture identity only; not a model of real D06 recovery permits.
        o = self.op(owner,key)
        if o is None or o['phase'] != 'result-ready' or not o['obstruction'] or o['result'] != result:
            raise Refusal('recovery')
        return (o['id'],o['version'],result)

    def publish(self, owner,key,result, *, recovery=None, fail=False):
        with self.tx():
            o = self.op(owner,key)
            if o is None:
                raise Refusal('absent')
            self.grant(owner,o['epoch'])
            if o['result'] is None or o['result'] != result:
                raise Refusal('result')
            if o['phase'] == 'published':
                return self.receipt(owner,key)
            if o['phase'] != 'result-ready':
                raise Refusal('phase')
            if o['obstruction'] and recovery != (o['id'],o['version'],result):
                raise Refusal('recovery')
            c = self.one('SELECT * FROM campaign WHERE id=? AND owner=?', (o['campaign'],owner))
            if c is None or c['active'] != o['id'] or c['head'] != o['base']:
                raise Refusal('frontier')
            parent = self.one('SELECT root FROM scene WHERE campaign=? AND sequence=?', (c['id'],c['head']))
            root = 'root:' + o['reserved_scene']
            self.db.execute('INSERT INTO fixture_root VALUES (?,?,?,?,?)', (root,o['id'],c['id'],parent['root'] if parent else None,'passage:'+result))
            if fail:
                raise Refusal('late-publication-failure')
            self.db.execute('INSERT INTO scene VALUES (?,?,?,?,?,?,?)', (o['reserved_scene'],c['id'],c['head']+1,o['id'],root,'offer:'+o['reserved_scene'],'continue'))
            self.db.execute('UPDATE campaign SET head=head+1,active=NULL WHERE id=?', (c['id'],))
            self.db.execute("UPDATE operation SET phase='published',obstruction=NULL,published_scene=?,version=version+1 WHERE id=?", (o['reserved_scene'],o['id']))
        return self.receipt(owner,key)

    def history(self, owner,campaign,sequence):
        self.grant(owner)
        row = self.one('''SELECT s.id,s.root,r.passage,s.offer,s.choice FROM scene s
            JOIN campaign c ON s.campaign=c.id JOIN fixture_root r ON s.root=r.id
            WHERE c.owner=? AND c.id=? AND s.sequence=?''', (owner,campaign,sequence))
        return tuple(row) if row else None


class Checks(unittest.TestCase):
    def setUp(self):
        self.l = Lab()

    def tearDown(self):
        self.l.db.close()

    def opening(self):
        c = self.l.start('a','k','premise')[2]
        p = self.l.prepare('a','k')
        self.l.admit_opening('a','k',p)
        self.l.running('a','k')
        r = self.l.save_result('a','k','opening')
        return c,r

    def test_reservation_replay_and_cross_owner(self):
        a = self.l.start('a','k','prompt\x00\r\n')
        self.assertEqual(a,self.l.start('a','k','prompt\x00\r\n'))
        self.assertEqual((self.l.count('operation'),self.l.count('campaign'),self.l.count('notice')),(1,0,0))
        with self.assertRaises(Refusal): self.l.start('a','k','different')
        self.assertIsNone(self.l.receipt('b','k'))
        self.assertNotEqual(a[2],self.l.start('b','k','prompt\x00\r\n')[2])

    def test_full_input_not_truncated(self):
        for k, text in [('ascii','x'*24000),('unicode','界'*24000),('escape','\x00'*23999+'x')]:
            self.l.start('a',k,text)
            row=self.l.op('a',k)
            self.assertEqual(json.loads(row['request'])[1],text)
        with self.assertRaises(Refusal): self.l.start('a','over','x'*24001)

    def test_opening_admission_rollback(self):
        self.l.start('a','k','premise'); p=self.l.prepare('a','k')
        with self.assertRaises(Refusal): self.l.admit_opening('a','k',p,fail=True)
        self.assertEqual([self.l.count(t) for t in ('campaign','stage','notice')],[0,0,0])
        self.assertEqual(self.l.receipt('a','k')[3],'preparing')
        self.l.admit_opening('a','k',p)
        self.assertEqual([self.l.count(t) for t in ('campaign','stage','notice')],[1,1,1])
        self.assertEqual(self.l.start('a','k','premise')[3],'admitted')
        self.assertEqual(self.l.count('notice'),1)

    def test_revocation_before_opening_admission(self):
        self.l.start('a','k','premise'); p=self.l.prepare('a','k')
        self.l.db.execute("UPDATE permission SET epoch=2 WHERE owner='a'")
        with self.assertRaises(Refusal): self.l.admit_opening('a','k',p)
        self.assertEqual(self.l.count('notice'),0)

    def test_one_successor_and_historical_replay(self):
        c,r=self.opening(); original=self.l.publish('a','k',r)
        before=self.l.history('a',c,1)
        args=(c,1,before[0],before[3],before[4])
        with self.assertRaises(Refusal): self.l.choose('a','k',*args)
        first=self.l.choose('a','d',*args)
        with self.assertRaises(Refusal): self.l.choose('a','other',*args)
        self.assertEqual(first,self.l.choose('a','d',*args))
        self.l.running('a','d'); r2=self.l.save_result('a','d','continuation')
        self.l.publish('a','d',r2)
        self.assertEqual(self.l.history('a',c,1),before)
        self.assertIsNone(self.l.history('b',c,1))
        self.assertEqual(self.l.publish('a','k',r),original)
        self.assertEqual(self.l.count('scene'),2)
        self.assertEqual(self.l.count('notice'),2)
        with self.assertRaises(Refusal): self.l.publish('a','k',r2)

    def test_atomic_publication_and_exact_recovery(self):
        c,r=self.opening()
        with self.assertRaises(Refusal): self.l.publish('a','k',r,fail=True)
        self.assertEqual([self.l.count(t) for t in ('fixture_root','scene')],[0,0])
        self.assertIsNone(self.l.history('a',c,1))
        version=self.l.receipt('a','k')[4]; self.l.hold('a','k',version)
        with self.assertRaises(Refusal): self.l.hold('a','k',version)
        with self.assertRaises(Refusal): self.l.save_result('a','k','replacement')
        with self.assertRaises(Refusal): self.l.publish('a','k',r)
        permit=self.l.recovery('a','k',r)
        final=self.l.publish('a','k',r,recovery=permit)
        self.assertEqual(final,self.l.publish('a','k',r))
        self.assertEqual([self.l.count(t) for t in ('fixture_root','scene')],[1,1])

    def test_revocation_before_publication(self):
        c,r=self.opening()
        self.l.db.execute("UPDATE permission SET epoch=2 WHERE owner='a'")
        with self.assertRaises(Refusal): self.l.publish('a','k',r)
        self.assertIsNone(self.l.history('a',c,1))
        self.assertEqual(self.l.count('fixture_root'),0)


if __name__ == '__main__':
    unittest.main(verbosity=2)
