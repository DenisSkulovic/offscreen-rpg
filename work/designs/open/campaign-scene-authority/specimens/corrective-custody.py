"""D04 AC-H01–H04 design discriminators, not implementation or native PG proof.
Serial file-backed SQLite, explicit fault/clock inputs, simplified identities and
payloads. Residual H01 models distinct committed reservation, SQL-only dispatch,
observed settlement and terminal non-dispatch closure. No actual PG lock schedules,
managed COMMIT classification, child attestation, D01/D02/D06 or HTTP.
"""
import hashlib
import json
import sqlite3
import tempfile
import unittest
from contextlib import contextmanager
from pathlib import Path


def canon(v):
    return json.dumps(v, separators=(',', ':'), ensure_ascii=False)


def sha(s):
    return hashlib.sha256(s.encode()).hexdigest()


def ref(v):
    return [v[0], sha(canon(v))]


class Refuse(Exception):
    pass


def require(v):
    if not v:
        raise Refuse()


class Model:
    def __init__(self, path):
        self.db = sqlite3.connect(path, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.capabilities = set()
        self.dispatch_capabilities = {}

    def seed(self):
        self.db.executescript('''
        CREATE TABLE op(id TEXT PRIMARY KEY,phase TEXT,version INTEGER,obstruction TEXT,reason TEXT,
          epoch INTEGER,write_ok INTEGER,start TEXT,bind TEXT,run TEXT,invocation TEXT,dispatch TEXT,settlement TEXT,
          mount_epoch INTEGER NOT NULL DEFAULT 1,mount_ok INTEGER NOT NULL DEFAULT 1,stage_fence INTEGER NOT NULL DEFAULT 0,
          effect_state TEXT NOT NULL DEFAULT 'none',
          terminal TEXT,saved TEXT,last_event TEXT,head INTEGER);
        INSERT INTO op(id,phase,version,epoch,write_ok,head) VALUES('o','admitted',2,1,1,0);
        CREATE TABLE synthetic_effect(invocation TEXT PRIMARY KEY, body TEXT NOT NULL, digest TEXT NOT NULL);
        CREATE TABLE event(id TEXT PRIMARY KEY,body TEXT NOT NULL,digest TEXT NOT NULL);
        CREATE TABLE permit(generation INTEGER PRIMARY KEY CHECK(generation IN (1,2)),
          body TEXT NOT NULL,digest TEXT NOT NULL,status TEXT NOT NULL,retirement TEXT);
        CREATE TABLE notice(id TEXT PRIMARY KEY);INSERT INTO notice VALUES('o');
        CREATE TABLE scene(id TEXT PRIMARY KEY);CREATE TABLE root(id TEXT PRIMARY KEY);
        ''')

    @contextmanager
    def tx(self):
        self.db.execute('BEGIN IMMEDIATE')
        try:
            yield
            self.db.execute('COMMIT')
        except BaseException:
            self.db.execute('ROLLBACK')
            raise

    def op(self):
        return self.db.execute('SELECT * FROM op').fetchone()

    def fresh(self, r, phase):
        require(r['phase'] == phase and r['write_ok'] and r['epoch'] == 1 and r['mount_epoch'] == 1 and r['mount_ok'] and not r['obstruction'] and not r['terminal'])

    def save_start(self):
        with self.tx():
            r = self.op(); self.fresh(r, 'admitted')
            require(not r['start'])
            self.db.execute('UPDATE op SET start=?', (canon(['start','o','host','run']),))

    def bind(self, observation, expected):
        with self.tx():
            r = self.op(); require(r['start'] and observation == ['obs','o','host','run'])
            if r['bind']:
                require(json.loads(r['bind'])[0] == observation)
                return 'ack'
            require(r['phase'] not in ('published','rejected'))
            if r['obstruction'] or r['terminal'] or not r['write_ok'] or r['epoch'] != 1 or expected != r['version']:
                self.db.execute('UPDATE op SET bind=?', (canon([observation,'late']),)); return 'late'
            self.fresh(r,'admitted')
            self.db.execute("UPDATE op SET bind=?,run='run',phase='running',version=version+1",(canon([observation,'bound']),))
            return 'bound'

    def reserve_effect(self, confirmed=True, deadline=30):
        with self.tx():
            r=self.op(); self.fresh(r,'running'); require(r['run'] and not r['invocation'])
            invocation=['i','o','run','Read selected fixture plan','host',r['version'],deadline]
            self.db.execute("UPDATE op SET invocation=?,effect_state='reserved'",(canon(invocation),))
        capability=object() if confirmed else None
        if capability is not None: self.dispatch_capabilities[capability]=canon(invocation)
        return invocation,capability

    def dispatch_effect(self, invocation, capability, clock=lambda:0, fail=False, ack=True):
        # Identity-local token is burned before acquisition. SQL observation + receipt are the effect.
        require(capability in self.dispatch_capabilities)
        expected=self.dispatch_capabilities.pop(capability)
        with self.tx():
            r=self.op();self.fresh(r,'running')
            require(expected==canon(invocation)==r['invocation'] and invocation[4]=='host')
            require(r['run']==invocation[2] and r['version']==invocation[5] and r['stage_fence']==0)
            require(r['effect_state']=='reserved' and not r['dispatch'] and not r['settlement'])
            require(clock()<invocation[6])
            dispatch=['d','o','run',ref(invocation),'host',invocation[5],'Selected fixture plan observed']
            self.db.execute('INSERT INTO synthetic_effect VALUES(?,?,?)',(invocation[0],canon(dispatch),sha(canon(dispatch))))
            self.db.execute("UPDATE op SET dispatch=?,effect_state='dispatched'",(canon(dispatch),))
            require(not fail and clock()<invocation[6])
        return dispatch if ack else None  # internal harness assertion only; real entrypoint returns ack

    def observe_dispatch(self, invocation):
        # Test-harness private inspection for assertions, not a callable result-disclosure route.
        # Models original observation, not an actual registered child.
        with self.tx():
            r=self.op();require(r['invocation']==canon(invocation))
            d=self.db.execute('SELECT * FROM synthetic_effect WHERE invocation=?',(invocation[0],)).fetchone()
            if r['dispatch'] is None:
                require(d is None);return None
            require(d and d['body']==r['dispatch'] and d['digest']==sha(r['dispatch']))
            return json.loads(r['dispatch'])

    def settle(self, evidence):
        with self.tx():
            r=self.op(); require(r['invocation'] and r['dispatch'])
            expected=['s','o','run',ref(json.loads(r['invocation'])),ref(json.loads(r['dispatch'])),'observed','Selected fixture plan observed']
            require(evidence==expected)
            d=self.db.execute("SELECT * FROM synthetic_effect WHERE invocation='i'").fetchone()
            require(d and d['body']==r['dispatch'] and d['digest']==sha(r['dispatch']))
            if r['settlement']:
                require(r['settlement']==canon(evidence)); return 'ack'
            require(r['phase'] not in ('published','rejected') and r['effect_state']=='dispatched')
            self.db.execute("UPDATE op SET settlement=?,effect_state='settled',stage_fence=1",(canon(evidence),));return 'recorded'

    def close_undispatched(self, invocation, terminal):
        with self.tx():
            r=self.op();require(r['invocation']==canon(invocation) and r['terminal']==canon(terminal))
            require(r['dispatch'] is None and self.db.execute('SELECT count(*) FROM synthetic_effect').fetchone()[0]==0)
            evidence=['s','o','run',ref(invocation),ref(terminal),'not-dispatched',None]
            if r['settlement']:
                require(r['settlement']==canon(evidence) and r['effect_state']=='closed-undispatched');return 'ack'
            require(r['phase'] not in ('published','rejected') and r['effect_state']=='reserved')
            self.db.execute("UPDATE op SET settlement=?,effect_state='closed-undispatched'",(canon(evidence),));return 'recorded'

    def complete(self):
        with self.tx():
            r=self.op();self.fresh(r,'running');require(r['run'] and r['effect_state'] in ('none','settled'))
            self.db.execute("UPDATE op SET saved=?,phase='result-ready',version=version+1",(canon(['result','o','run',r['settlement']]),))

    def mark(self, event, expected):
        ident,kind,evidence=event; raw=canon(event)
        with self.tx():
            r=self.op(); prior=self.db.execute('SELECT * FROM event WHERE id=?',(ident,)).fetchone()
            if prior:
                require(r['last_event']==ident and prior['body']==raw and prior['digest']==sha(raw));return 'ack'
            require(r['version']==expected and r['phase'] not in ('published','rejected'))
            phase,obs,reason,terminal=r['phase'],r['obstruction'],r['reason'],r['terminal']
            pending=r['effect_state'] in ('reserved','dispatched')
            if kind=='park':
                require(phase in ('admitted','running') and not obs and not pending and evidence==['confirmed-rollback','o'])
                obs,reason='held','execution-unavailable'
            elif kind=='publication-hold':
                require(phase=='result-ready' and not obs and not pending and evidence==['confirmed-rollback','o'])
                obs,reason='held','publication-unavailable'
            elif kind=='revoked':
                require(not r['write_ok'] or r['epoch']!=1 or not r['mount_ok'] or r['mount_epoch']!=1)
                require(not obs)
                obs,reason=('uncertain','effect-unsettled') if pending else ('held','authority-revoked')
            elif kind=='effect-unsettled':
                require(pending and obs in (None,'held') and evidence==[ref(json.loads(r['invocation'])),'fault'])
                obs,reason='uncertain','effect-unsettled'
            elif kind=='conflict':
                require(obs in (None,'held') and evidence==['observed-crossed-binding','o'])
                obs,reason='uncertain','custody-conflict'
            elif kind=='terminal':
                require(r['start'] and not terminal and evidence==[ref(json.loads(r['start'])),'host','run','reaped'])
                terminal=raw
                if pending:
                    if obs!='uncertain': obs,reason='uncertain','effect-unsettled'
                elif not r['saved']: phase,obs,reason='rejected',None,'execution-rejected'
                elif not obs: obs,reason='held','execution-unavailable'
            elif kind=='terminal-reconciled':
                require(terminal and not pending and not r['saved'] and evidence==[ref(json.loads(terminal)),r['settlement']])
                phase,obs,reason='rejected',None,'execution-rejected'
            else: raise Refuse()
            self.db.execute('INSERT INTO event VALUES(?,?,?)',(ident,raw,sha(raw)))
            self.db.execute('UPDATE op SET phase=?,obstruction=?,reason=?,terminal=?,last_event=?,version=version+1', (phase,obs,reason,terminal,ident))
            return 'recorded'

    def reserve_recovery(self, host, now, confirmed=True):
        with self.tx():
            r=self.op(); require(r['phase']=='result-ready' and (r['obstruction'] or r['terminal']) and r['saved'] and r['write_ok'] and r['epoch']==1)
            rows=self.db.execute('SELECT * FROM permit ORDER BY generation').fetchall()
            require(len(rows)<2 and all(x['status']=='retired' for x in rows))
            p=['p'+str(len(rows)+1),'publication','o',ref(json.loads(r['saved'])),len(rows)+1,host,r['version'],now+30]
            self.db.execute('INSERT INTO permit VALUES(?,?,?,\'reserved\',NULL)',(p[4],canon(p),sha(canon(p))))
        if confirmed: self.capabilities.add(canon(p))
        return p

    def retire(self,p,registered_exit):
        # A controlled parent observation is modeled as a tuple, NOT real process proof.
        with self.tx():
            row=self.db.execute('SELECT * FROM permit WHERE generation=?',(p[4],)).fetchone()
            require(row and row['body']==canon(p) and row['digest']==sha(canon(p)))
            expected=['exit',p[1],p[2],p[3],ref(p),p[4],p[5],'reaped']
            require(registered_exit==expected)
            if row['status']=='retired': require(row['retirement']==canon(expected));return
            require(row['status']=='reserved' and self.op()['phase']!='published')
            self.db.execute("UPDATE permit SET status='retired',retirement=? WHERE generation=?",(canon(expected),p[4]))

    def publish(self,p=None,clock=lambda:0,fail=False):
        capability=p is not None and canon(p) in self.capabilities
        if capability:self.capabilities.remove(canon(p))
        with self.tx():
            r=self.op();require(r['write_ok'] and r['epoch']==1 and r['saved'])
            if r['phase']=='published':
                if p:require(p[3]==ref(json.loads(r['saved'])))
                return 'ack'
            require(r['phase']=='result-ready' and (not r['invocation'] or r['settlement']))
            if p is None: self.fresh(r,'result-ready')
            else:
                row=self.db.execute('SELECT * FROM permit ORDER BY generation DESC LIMIT 1').fetchone()
                require(capability and row and row['status']=='reserved' and row['body']==canon(p) and p[3]==ref(json.loads(r['saved'])) and p[6]==r['version'] and (r['obstruction'] or r['terminal']) and clock()<p[7])
                self.db.execute("UPDATE permit SET status='consumed' WHERE generation=?",(p[4],))
            self.db.execute("INSERT INTO scene VALUES('s')");self.db.execute("INSERT INTO root VALUES('r')")
            self.db.execute("UPDATE op SET phase='published',head=1,version=version+1,obstruction=NULL,reason=NULL")
            require(not fail and (p is None or clock()<p[7]))
            return 'published'

    def close(self): self.db.close();self.capabilities.clear();self.dispatch_capabilities.clear()


# Source-shaped deterministic selected membership witness, separate from SQLite
# transition model. IDs are symbolic here; production fixture will use exact UUIDs.
MAP='The greenhouse has a blue-glass latch.'
FACT='The latch is marked with blue glass.'
CHOICE=['choice-1','inspect-latch','Inspect the latch','Inspect the greenhouse latch',None]
CARE=['choice-2','ask-caretaker','Ask the caretaker','Ask the caretaker about the greenhouse',None]


def member(root,slot,version,doc,body):
    return [root,'world/fixture-map.md','map',slot,version,['scope',doc,sha(canon([doc,body])),1]]


def plan(owner, captured, choice, source, permission, catalogue, mount):
    require(owner=='a' and captured[0]=='base' and captured[1]==choice and choice in (CHOICE,CARE))
    if choice==CARE:
        require(source is None);return ['plan',captured,None,None]
    require(source is not None and source[1]==captured[2])
    if source[0]=='local':
        require(source==['local',member('root','slot','version','map',MAP)] and captured[3]==[])
    else:
        require(source[0]=='mounted' and catalogue[0]==owner and mount[0]==owner and mount[1] and mount[2]==captured[3] and source[2:]==[catalogue[1],catalogue[2],mount[2]])
        require(source[1]==member('root','slot','version','pointer',canon(['pointer',catalogue[1],catalogue[2],mount[2]])))
        require(catalogue[2]==member('mounted-root','m-slot','m-version','m-map',MAP))
    return ['plan',captured,source,['fact-doc','fact-slot','fact-version','world/fixture-latch.md',FACT,source] if permission>=1 else None]


class Checks(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.path=Path(self.tmp.name)/'w.db';self.f=Model(self.path);self.f.seed()
    def tearDown(self): self.f.close();self.tmp.cleanup()
    def restart(self): self.f.close();self.f=Model(self.path)
    def running(self): self.f.save_start();self.f.bind(['obs','o','host','run'],2)
    def ready(self): self.running();self.f.complete()
    def mark(self,kind,evidence,ident='e'):return self.f.mark([ident,kind,evidence],self.f.op()['version'])
    def terminal(self,ident='t'):return self.mark('terminal',[ref(json.loads(self.f.op()['start'])),'host','run','reaped'],ident)
    def settlement(self):return ['s','o','run',ref(json.loads(self.f.op()['invocation'])),ref(json.loads(self.f.op()['dispatch'])),'observed','Selected fixture plan observed']
    def exit(self,p):return ['exit',p[1],p[2],p[3],ref(p),p[4],p[5],'reaped']
    def test_hold_before_start(self):
        self.mark('park',['confirmed-rollback','o']);v=self.f.op()['version']
        with self.assertRaises(Refuse):self.f.save_start()
        self.assertEqual((self.f.op()['start'],self.f.op()['version']),(None,v))
    def test_start_then_hold_delayed_bind(self):
        self.f.save_start();self.mark('park',['confirmed-rollback','o']);v=self.f.op()['version']
        self.assertEqual(self.f.bind(['obs','o','host','run'],2),'late');self.restart()
        self.assertEqual(self.f.bind(['obs','o','host','run'],2),'ack');self.assertEqual((self.f.op()['run'],self.f.op()['phase'],self.f.op()['version']),(None,'admitted',v))
        with self.assertRaises(Refuse):self.f.reserve_effect()
    def test_bind_then_hold(self):
        self.running();self.mark('park',['confirmed-rollback','o']);v=self.f.op()['version']
        self.assertEqual(self.f.bind(['obs','o','host','run'],2),'ack');self.assertEqual(self.f.op()['version'],v)
        with self.assertRaises(Refuse):self.f.reserve_effect()
    def test_same_phase_escalation_and_replay(self):
        self.running();self.mark('park',['confirmed-rollback','o']);v=self.f.op()['version'];e=['conf','conflict',['observed-crossed-binding','o']]
        self.f.mark(e,v);self.assertEqual((self.f.op()['phase'],self.f.op()['obstruction']),('running','uncertain'))
        self.assertEqual(self.f.mark(e,v),'ack');self.assertEqual(self.f.op()['version'],v+1)
        with self.assertRaises(Refuse):self.f.mark(['different','conflict',e[2]],v+1)
        with self.assertRaises(Refuse):self.f.mark(['conf','conflict',['other']],v+1)
    def test_terminal_before_bind(self):
        self.f.save_start();self.terminal();self.restart()
        self.assertEqual(self.f.op()['phase'],'rejected')
        with self.assertRaises(Refuse):self.f.bind(['obs','o','host','run'],2)
        self.assertIsNone(self.f.op()['run'])
    def test_late_exact_settlement_after_revoke_and_terminal(self):
        self.running();inv,cap=self.f.reserve_effect();self.f.dispatch_effect(inv,cap);self.terminal();self.f.db.execute('UPDATE op SET write_ok=0,epoch=2');v=self.f.op()['version'];e=self.settlement()
        self.f.settle(e);self.restart();self.assertEqual(self.f.settle(e),'ack');self.assertEqual(self.f.op()['version'],v)
        for idx in range(len(e)):
            altered=e[:];altered[idx]='crossed'
            with self.assertRaises(Refuse):self.f.settle(altered)
        with self.assertRaises(Refuse):self.f.complete()
        self.mark('terminal-reconciled',[ref(json.loads(self.f.op()['terminal'])),self.f.op()['settlement']],'r')
        self.assertEqual(self.f.op()['phase'],'rejected')
    def test_terminal_after_saved_recovery_only(self):
        self.ready();self.terminal();self.restart()
        with self.assertRaises(Refuse):self.f.publish()
        with self.assertRaises(Refuse):self.f.complete()
        p=self.f.reserve_recovery('h',0);self.assertEqual(self.f.publish(p,lambda:1),'published')
        self.assertEqual(self.f.publish(p,lambda:100),'ack');self.assertEqual(self.f.db.execute('SELECT count(*) FROM scene').fetchone()[0],1)
    def test_terminal_forgery(self):
        self.running()
        with self.assertRaises(Refuse):self.mark('terminal',[['fake','sha'],'host','run','reaped'])
        self.assertIsNone(self.f.op()['terminal']);self.assertEqual(self.f.db.execute('SELECT count(*) FROM event').fetchone()[0],0)
    def test_unknown_reservation_retirement_generation_and_crossing(self):
        self.ready();self.terminal();p=self.f.reserve_recovery('h1',0,confirmed=False);self.restart()
        with self.assertRaises(Refuse):self.f.publish(p,lambda:1)
        e=self.exit(p)
        for idx in range(len(e)):
            changed=e[:];changed[idx]='wrong'
            with self.assertRaises(Refuse):self.f.retire(p,changed)
        self.f.retire(p,e);p2=self.f.reserve_recovery('h2',2)
        old=self.f.db.execute('SELECT * FROM permit WHERE generation=1').fetchone();self.assertEqual((old['body'],old['status'],old['retirement']),(canon(p),'retired',canon(e)))
        with self.assertRaises(Refuse):self.f.publish(p,lambda:3)
        self.assertEqual(self.f.publish(p2,lambda:3),'published')
    def test_expiry_after_writes_rolls_back_and_burns(self):
        self.ready();self.terminal();p=self.f.reserve_recovery('h',0);times=iter([29,30])
        with self.assertRaises(Refuse):self.f.publish(p,lambda:next(times))
        self.assertEqual(self.f.op()['phase'],'result-ready');self.assertEqual(self.f.db.execute('SELECT count(*) FROM root').fetchone()[0],0)
        self.assertEqual(self.f.db.execute('SELECT status FROM permit').fetchone()[0],'reserved')
        with self.assertRaises(Refuse):self.f.publish(p,lambda:29)
    def test_expiry_at_first_post_lock_read(self):
        self.ready();self.terminal();p=self.f.reserve_recovery('h',0)
        with self.assertRaises(Refuse):self.f.publish(p,lambda:30)
        self.assertEqual(self.f.op()['head'],0)
    def test_new_mark_invalidates_permit_and_gen_two_limit(self):
        self.ready();self.mark('publication-hold',['confirmed-rollback','o']);p=self.f.reserve_recovery('h',0);self.terminal()
        with self.assertRaises(Refuse):self.f.publish(p,lambda:1)
        self.f.retire(p,self.exit(p));p2=self.f.reserve_recovery('h2',2);self.f.retire(p2,self.exit(p2))
        with self.assertRaises(Refuse):self.f.reserve_recovery('h3',3)
    def test_local_fact_caretaker_reference_only_and_crossed_choice(self):
        m=member('root','slot','version','map',MAP);source=['local',m];base=['base',CHOICE,m,[]]
        self.assertEqual(plan('a',base,CHOICE,source,1,None,None)[3][4],FACT)
        self.assertIsNone(plan('a',base,CHOICE,source,0,None,None)[3]);self.assertIsNone(plan('a',['base',CARE,m,[]],CARE,None,1,None,None)[3])
        with self.assertRaises(Refuse):plan('a',base,CARE,None,1,None,None)
        for idx in range(len(m)):
            altered=m[:];altered[idx]='crossed'
            with self.assertRaises(Refuse):plan('a',['base',CHOICE,altered,[]],CHOICE,['local',altered],1,None,None)
    def test_mounted_source_and_revocation(self):
        mm=member('mounted-root','m-slot','m-version','m-map',MAP);cat=['a',['catalogue','digest'],mm];g=['attachment','release',1,'grant',1];mount=['a',True,g]
        ptr=member('root','slot','version','pointer',canon(['pointer',cat[1],mm,g]));source=['mounted',ptr,cat[1],mm,g];base=['base',CHOICE,ptr,g]
        saved=plan('a',base,CHOICE,source,1,cat,mount);self.assertEqual(saved[3][4],FACT)
        for altered in (['b',True,g],['a',False,g],['a',True,['attachment','release',2,'grant',1]]):
            with self.assertRaises(Refuse):plan('a',base,CHOICE,source,1,cat,altered)
        with self.assertRaises(Refuse):plan('b',base,CHOICE,source,1,cat,mount)
        self.assertEqual(saved[3][5],source)  # historical retained selection not replaced by current mount
    def effect_count(self): return self.f.db.execute('SELECT count(*) FROM synthetic_effect').fetchone()[0]
    def test_dispatch_revocation_wins_and_aba(self):
        self.running();inv,cap=self.f.reserve_effect();v=self.f.op()['version']
        self.f.db.execute('UPDATE op SET write_ok=0,epoch=2')
        with self.assertRaises(Refuse):self.f.dispatch_effect(inv,cap)
        self.assertEqual((self.effect_count(),self.f.op()['effect_state'],self.f.op()['version']),(0,'reserved',v))
        self.f.db.execute('UPDATE op SET write_ok=1,epoch=3')
        with self.assertRaises(Refuse):self.f.dispatch_effect(inv,cap)
        self.assertEqual(self.effect_count(),0)
    def test_dispatch_aba_before_first_attempt(self):
        self.running();inv,cap=self.f.reserve_effect()
        self.f.db.execute('UPDATE op SET write_ok=0,epoch=2')
        self.f.db.execute('UPDATE op SET write_ok=1,epoch=3')
        with self.assertRaises(Refuse):self.f.dispatch_effect(inv,cap)
        self.assertEqual(self.effect_count(),0)
    def test_dispatch_pending_no_false_hold_or_unfenced_closure(self):
        self.running();inv,cap=self.f.reserve_effect();v=self.f.op()['version']
        with self.assertRaises(Refuse):self.mark('park',['confirmed-rollback','o'])
        with self.assertRaises(Refuse):self.f.close_undispatched(inv,None)
        self.assertEqual(self.f.op()['version'],v)
        self.mark('effect-unsettled',[ref(inv),'fault']);v=self.f.op()['version']
        with self.assertRaises(Refuse):self.f.dispatch_effect(inv,cap)
        self.assertEqual((self.effect_count(),self.f.op()['obstruction'],self.f.op()['version']),(0,'uncertain',v))
    def test_dispatch_mount_revocation_wins(self):
        self.running();inv,cap=self.f.reserve_effect()
        self.f.db.execute('UPDATE op SET mount_ok=0,mount_epoch=2')
        with self.assertRaises(Refuse):self.f.dispatch_effect(inv,cap)
        self.assertEqual(self.effect_count(),0)
    def test_dispatch_obstruction_wins(self):
        self.running();inv,cap=self.f.reserve_effect();self.mark('conflict',['observed-crossed-binding','o']);v=self.f.op()['version']
        with self.assertRaises(Refuse):self.f.dispatch_effect(inv,cap)
        self.assertEqual((self.effect_count(),self.f.op()['version'],self.f.op()['obstruction']),(0,v,'uncertain'))
    def test_dispatch_terminal_wins_close_without_result(self):
        self.running();inv,cap=self.f.reserve_effect();self.terminal();v=self.f.op()['version'];t=json.loads(self.f.op()['terminal'])
        with self.assertRaises(Refuse):self.f.dispatch_effect(inv,cap)
        with self.assertRaises(Refuse):self.f.settle(['forged-result'])
        self.assertEqual(self.f.close_undispatched(inv,t),'recorded');self.restart()
        self.assertEqual(self.f.close_undispatched(inv,t),'ack')
        self.assertEqual((self.effect_count(),self.f.op()['effect_state'],self.f.op()['stage_fence'],self.f.op()['version']),(0,'closed-undispatched',0,v))
        with self.assertRaises(Refuse):self.f.complete()
        self.mark('terminal-reconciled',[ref(t),self.f.op()['settlement']],'r')
        self.assertEqual(self.f.op()['phase'],'rejected')
    def test_dispatch_wins_revocation_and_late_settlement(self):
        self.running();inv,cap=self.f.reserve_effect();v=self.f.op()['version'];d=self.f.dispatch_effect(inv,cap)
        self.assertEqual((self.effect_count(),self.f.op()['effect_state'],self.f.op()['version']),(1,'dispatched',v))
        with self.assertRaises(Refuse):self.f.dispatch_effect(inv,cap)
        self.f.db.execute('UPDATE op SET write_ok=0,epoch=2');self.mark('revoked',[]);v=self.f.op()['version']
        self.restart();self.assertEqual(self.f.observe_dispatch(inv),d)
        self.assertEqual(self.f.settle(self.settlement()),'recorded')
        self.assertEqual((self.effect_count(),self.f.op()['stage_fence'],self.f.op()['version']),(1,1,v))
        with self.assertRaises(Refuse):self.f.complete()
        self.assertEqual(self.f.db.execute('SELECT count(*) FROM notice').fetchone()[0],1)
    def test_dispatch_unknown_reservation_no_capability(self):
        self.running();inv,cap=self.f.reserve_effect(confirmed=False);self.restart()
        self.assertIsNone(self.f.observe_dispatch(inv))
        with self.assertRaises(Refuse):self.f.dispatch_effect(inv,cap)
        with self.assertRaises(Refuse):self.f.reserve_effect()
        self.assertEqual(self.effect_count(),0)
    def test_dispatch_unknown_commit_observe_not_redispatch(self):
        self.running();inv,cap=self.f.reserve_effect();self.assertIsNone(self.f.dispatch_effect(inv,cap,ack=False));self.restart()
        self.assertIsNotNone(self.f.observe_dispatch(inv));self.terminal()
        with self.assertRaises(Refuse):self.f.close_undispatched(inv,json.loads(self.f.op()['terminal']))
        with self.assertRaises(Refuse):self.f.dispatch_effect(inv,cap)
        self.f.settle(self.settlement());self.assertEqual(self.effect_count(),1)
    def test_dispatch_final_expiry_rolls_back_burns(self):
        self.running();inv,cap=self.f.reserve_effect();times=iter([29,30])
        with self.assertRaises(Refuse):self.f.dispatch_effect(inv,cap,clock=lambda:next(times))
        self.assertIsNone(self.f.observe_dispatch(inv));self.assertEqual(self.effect_count(),0)
        with self.assertRaises(Refuse):self.f.dispatch_effect(inv,cap)
    def test_dispatch_expired_before_effect(self):
        self.running();inv,cap=self.f.reserve_effect()
        with self.assertRaises(Refuse):self.f.dispatch_effect(inv,cap,clock=lambda:30)
        self.assertEqual(self.effect_count(),0)
    def test_dispatch_crossed_identity_and_rollback(self):
        self.running();inv,cap=self.f.reserve_effect();bad=inv[:];bad[4]='other-host'
        with self.assertRaises(Refuse):self.f.dispatch_effect(bad,cap)
        self.assertEqual(self.effect_count(),0)
        with self.assertRaises(Refuse):self.f.dispatch_effect(inv,cap)
    def test_dispatch_effect_write_rollback(self):
        self.running();inv,cap=self.f.reserve_effect()
        with self.assertRaises(Refuse):self.f.dispatch_effect(inv,cap,fail=True)
        self.restart();self.assertIsNone(self.f.observe_dispatch(inv));self.assertEqual(self.effect_count(),0)
        self.terminal();self.f.close_undispatched(inv,json.loads(self.f.op()['terminal']))
        self.assertEqual(self.effect_count(),0)
    def test_dispatch_settlement_required_before_complete(self):
        self.running();inv,cap=self.f.reserve_effect()
        with self.assertRaises(Refuse):self.f.settle(['forged'])
        with self.assertRaises(Refuse):self.f.complete()
        self.f.dispatch_effect(inv,cap)
        with self.assertRaises(Refuse):self.f.complete()
        self.f.settle(self.settlement());self.f.complete();self.assertEqual((self.effect_count(),self.f.op()['phase']),(1,'result-ready'))
    def test_bound_budget_arithmetic(self):
        self.assertEqual(1024+128+192+32+2*128+16*4+8+128,1832)
        self.assertEqual(8+8+2+2+4+4+4+64+4+4+8+16,128)
        self.assertLess(128,192)
        self.assertLess(1832,2048);self.assertEqual(12*2+4*2,32)


if __name__=='__main__':unittest.main(verbosity=2)
