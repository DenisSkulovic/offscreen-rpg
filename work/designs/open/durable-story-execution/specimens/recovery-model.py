#!/usr/bin/env python3
"""D06 abstract state model. Fake atomic writes/time/native evidence, not native proof."""
from dataclasses import dataclass, field
import unittest

@dataclass
class Spine:
    scope: str = 'op/mission/capture/route'
    count: int = 0
    lease: int = 0
    now: int = 0
    first: int = 0
    last: int | None = None
    run: str | None = None
    parked: bool = False
    seen: bool = False
    active: bool = True
    closed: bool = False
    acked: bool = False
    permits: set = field(default_factory=set)
    sends: list = field(default_factory=list)
    invokes: dict = field(default_factory=dict)
    delivery: tuple | None = None
    result: tuple | None = None
    receipt: tuple | None = None
    effects: int = 0
    pubs: int = 0
    def claim(self):
        self.lease += 1
        return self.lease
    def reserve(self, lease, *, observed='not-found', confirmed=True):
        if lease != self.lease or self.run or self.parked or self.seen or not self.active or observed != 'not-found' or self.count >= 3:
            return None
        if self.now >= self.first+90 or (self.last is not None and self.now < self.last+(10 if self.count==1 else 20)):
            return None
        self.last=self.now; self.count+=1
        token=(self.count, lease)
        if confirmed: self.permits.add(token); return token
        return None
    def send(self, token):
        if token not in self.permits: return False
        self.permits.remove(token)
        if token[1]!=self.lease or self.run or self.parked or not self.active or self.now>=self.first+90: return False
        self.sends.append((token,self.scope)); return True
    def observe_positive(self):
        self.seen=True
    def bind(self, run, scope, *, positive=True, running=True):
        if not positive or not run or not self.count: return False
        self.observe_positive()
        if self.run: return self.run==run and scope==self.scope
        if scope!=self.scope or not running:
            self.parked=True; return False
        if not self.active or self.parked or self.now>=self.first+120: return False
        self.run=run; return True
    def park(self):
        if not self.run and self.now>=self.first+120: self.parked=True
        return self.parked
    def ack(self, lease):
        if lease!=self.lease or not (self.run or self.parked) or self.acked: return False
        self.acked=True; return True
    def gate(self, run):
        return self.active and not self.parked and not self.closed and self.run==run and run is not None
    def invoke(self, run, key, request):
        if not self.gate(run) or self.delivery: return False
        if key in self.invokes: return self.invokes[key]==request
        self.invokes[key]=request; self.effects+=1; return True
    def freeze(self, run, candidate, observations):
        if not self.gate(run): return False
        value=(run,candidate,observations)
        if self.delivery is None: self.delivery=value
        return self.delivery==value
    def finish(self, delivery, body, seal):
        if not self.gate(self.run) or delivery!=self.delivery or delivery is None: return False
        value=(delivery,body,seal)
        if self.result is None: self.result=value
        return self.result==value
    def publish(self, result, *, frontier=True, commit=True):
        if self.receipt: return self.receipt if self.receipt[0]==result else None
        if not self.active or not frontier or not result or result!=self.result or not commit: return None
        self.receipt=(result,'scene'); self.pubs+=1; return self.receipt

def start():
    s=Spine(); l=s.claim(); assert s.send(s.reserve(l)); return s,l

def bound():
    s,l=start(); assert s.bind('r1',s.scope); return s,l

class Recovery(unittest.TestCase):
    def test_crash_before_send_recovers(self):
        s=Spine(); s.reserve(s.claim()); s.now=10; l=s.claim(); self.assertTrue(s.send(s.reserve(l))); self.assertTrue(s.bind('r1',s.scope))
    def test_unknown_reservation_no_send(self):
        s=Spine(); l=s.claim(); self.assertIsNone(s.reserve(l,confirmed=False)); self.assertFalse(s.send((1,l))); s.now=10; self.assertTrue(s.send(s.reserve(s.claim())))
    def test_read_unavailable_never_start(self):
        s=Spine(); self.assertIsNone(s.reserve(s.claim(),observed='unavailable')); self.assertEqual(s.count,0)
    def test_gate_before_binding(self):
        s,l=start(); self.assertFalse(s.invoke('r1','a','x')); self.assertTrue(s.bind('r1',s.scope)); self.assertTrue(s.invoke('r1','a','x'))
    def test_lost_ack_and_stale_lease(self):
        s,l=start(); l2=s.claim(); self.assertTrue(s.bind('r1',s.scope)); self.assertFalse(s.ack(l)); self.assertTrue(s.ack(l2)); self.assertIsNone(s.reserve(l2))
    def test_two_physical_runs_only_one_bound(self):
        s,l=start(); s.now=10; self.assertTrue(s.send(s.reserve(s.claim()))); self.assertTrue(s.bind('r2',s.scope)); self.assertFalse(s.bind('r1',s.scope)); self.assertFalse(s.invoke('r1','a','x')); self.assertTrue(s.invoke('r2','a','x')); self.assertEqual(s.effects,1)
    def test_changed_descriptor_or_closed(self):
        s,l=start(); self.assertFalse(s.bind('r1','different')); self.assertFalse(s.bind('r1',s.scope,running=False)); self.assertFalse(s.gate('r1'))
    def test_exhaustion_park_late_run(self):
        s,l=start(); s.now=10; s.send(s.reserve(s.claim())); s.now=30; l=s.claim(); s.send(s.reserve(l)); self.assertFalse(s.park()); s.now=120; self.assertTrue(s.park()); self.assertTrue(s.ack(l)); self.assertFalse(s.bind('late',s.scope)); self.assertIsNone(s.reserve(l))
    def test_unavailable_before_first_reservation_parks(self):
        s=Spine(); l=s.claim(); self.assertIsNone(s.reserve(l,observed='unavailable')); s.now=120; self.assertTrue(s.park()); self.assertTrue(s.ack(l))
    def test_last_attempt_can_bind_before_deadline(self):
        s,l=start(); s.now=10; s.send(s.reserve(s.claim())); s.now=30; s.send(s.reserve(s.claim())); s.now=100; self.assertFalse(s.park()); self.assertTrue(s.bind('r3',s.scope))
    def test_positive_unreadable_then_not_found(self):
        s,l=start(); s.observe_positive(); s.now=30; self.assertIsNone(s.reserve(s.claim())); self.assertTrue(s.bind('r1',s.scope))
    def test_closed_candidate_prevents_replacement(self):
        s,l=start(); self.assertFalse(s.bind('r1',s.scope,running=False)); s.now=30; self.assertIsNone(s.reserve(s.claim())); self.assertFalse(s.bind('r2',s.scope)); self.assertTrue(s.ack(s.lease))
    def test_expired_bind(self):
        s,l=start(); s.now=120; self.assertFalse(s.bind('late',s.scope)); self.assertTrue(s.park())
    def test_bound_history_missing_no_restart(self):
        s,l=bound(); s.now=1000; self.assertIsNone(s.reserve(s.claim())); self.assertFalse(s.bind('replacement',s.scope))
    def test_activity_same_key(self):
        s,l=bound(); self.assertTrue(s.invoke('r1','a','x')); self.assertTrue(s.invoke('r1','a','x')); self.assertFalse(s.invoke('r1','a','y')); self.assertEqual(s.effects,1)
    def test_crossed_terminal_and_late_tool(self):
        s,l=bound(); self.assertTrue(s.freeze('r1','c','o')); self.assertFalse(s.freeze('r1','c','other')); self.assertFalse(s.invoke('r1','a','x'))
    def test_closed_without_final_no_publication(self):
        s,l=bound(); s.freeze('r1','c','o'); s.closed=True; self.assertFalse(s.finish(s.delivery,'b','s')); self.assertIsNone(s.publish(None))
    def test_final_publication_only_recovery(self):
        s,l=bound(); s.freeze('r1','c','o'); s.finish(s.delivery,'b','s'); s.closed=True; self.assertIsNone(s.publish(s.result,commit=False)); self.assertIsNone(s.publish(s.result,frontier=False)); r=s.publish(s.result); self.assertIsNotNone(r); self.assertEqual(s.publish(s.result,frontier=False),r); self.assertEqual(s.pubs,1); self.assertFalse(s.invoke('r1','b','y'))
    def test_revocation_fences_effect_and_publication(self):
        s,l=bound(); s.freeze('r1','c','o'); s.finish(s.delivery,'b','s'); s.active=False; self.assertFalse(s.gate('r1')); self.assertIsNone(s.publish(s.result))

if __name__=='__main__': unittest.main()
