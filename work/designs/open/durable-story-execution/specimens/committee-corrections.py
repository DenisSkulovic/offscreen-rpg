#!/usr/bin/env python3
"""D06 pass-01 corrections: abstract predicate tests only, not SQL/Temporal/auth proof."""
import re
import unittest
from dataclasses import dataclass

V7 = "01a224b6-e8dc-7bca-9c46-5e5ade6204f5"
V4 = "12345678-1234-4234-8234-123456789abc"
WRONG = "01a224b6-e961-7698-8c01-b88dc67f4564"
NIL = "00000000-0000-0000-0000-000000000000"

def native_id(s):
    return isinstance(s, str) and s != NIL and re.fullmatch(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", s) is not None

def local_id(s):
    return native_id(s) and s[14] == "4" and s[19] in "89ab"

@dataclass
class Row:
    count: int = 0
    positive: bool = False
    parked: bool = False
    run: str | None = None
    owner_status: str = "admitted"
    lease: int = 1
    acked: bool = False
    effects: int = 0
    receipt: str | None = None
    version: int = 1
    enabled: bool = True
    same_epoch: bool = True
    # These are *modeled* trusted provenance facts, not actual authentication.
    def reserve(self, confirmed=True):
        if self.positive or self.parked or self.run or self.count >= 3:
            return None
        self.count += 1
        return object() if confirmed else None
    def observe(self, run, snapshot_count):
        if self.run:
            return self.run == run
        self.positive = True
        if not snapshot_count or not self.count:
            self.parked = True
            self.owner_status = "held"
            return False
        if self.parked or not native_id(run):
            return False
        self.run = run
        self.owner_status = "running"
        return True
    def ack(self, lease):
        if lease != self.lease or not (self.parked or self.run):
            return False
        self.acked = True
        return True
    def effect(self, run):
        if not self.count or self.parked or not self.run or self.run != run:
            return False
        self.effects += 1
        return True
    def publication(self, origin, *, run=None, context=True, result="R", frontier=True, permit=False, owns=True):
        if origin == "native":
            authentic = context and self.run is not None and run == self.run
        else:
            authentic = context and origin in ("recovery", "receipt-only")
        if not (authentic and self.run and self.count and result == "R" and owns and self.enabled and self.same_epoch):
            return None
        if self.receipt:
            return self.receipt
        if origin == "receipt-only" or not frontier or (origin == "recovery" and not permit):
            return None
        self.receipt = "published-R"
        self.version += 1
        return self.receipt

class Corrections(unittest.TestCase):
    def bound(self):
        r = Row(); self.assertIsNotNone(r.reserve()); self.assertTrue(r.observe(V7, 1)); return r
    def test_native_v7_and_local_v4(self):
        self.assertTrue(native_id(V7)); self.assertFalse(local_id(V7)); self.assertTrue(local_id(V4)); self.assertTrue(native_id(V4))
    def test_noncanonical(self):
        for s in (NIL, V7.upper(), V7+"\n", V7[:-1], None, V7.replace("-", "")):
            self.assertFalse(native_id(s))
    def test_zero_reservation_sticky_park(self):
        r=Row(); self.assertFalse(r.observe(V7,0)); self.assertIsNone(r.run); self.assertTrue(r.positive); self.assertTrue(r.parked); self.assertEqual(r.owner_status,"held"); self.assertIsNone(r.reserve()); self.assertFalse(r.effect(V7)); self.assertIsNone(r.publication("native",run=V7)); self.assertFalse(r.ack(0)); self.assertTrue(r.ack(1)); self.assertEqual(r.effects,0)
    def test_zero_snapshot_races_reservation(self):
        r=Row(); r.reserve(); self.assertFalse(r.observe(V7,0)); self.assertTrue(r.parked); self.assertFalse(r.observe(V7,1)); self.assertFalse(r.effect(V7))
    def test_unknown_commit_reservation_reconciles_no_permit(self):
        r=Row(); self.assertIsNone(r.reserve(confirmed=False)); self.assertEqual(r.count,1); self.assertTrue(r.observe(V7,r.count)); self.assertEqual(r.run,V7); self.assertIsNone(r.reserve()); self.assertFalse(r.effect(WRONG)); self.assertTrue(r.effect(V7))
    def test_no_ack_before_binding_or_park(self):
        r=Row(); self.assertFalse(r.ack(1)); r.reserve(); self.assertFalse(r.ack(1)); r.observe(V7,1); self.assertTrue(r.ack(1))
    def test_historical_native_context_and_frontier(self):
        r=self.bound(); receipt=r.publication("native",run=V7); ver=r.version; self.assertEqual(r.publication("native",run=V7,frontier=False),receipt); self.assertIsNone(r.publication("native",run=WRONG,frontier=False)); self.assertIsNone(r.publication("native",run=V7,context=False)); self.assertIsNone(r.publication("native",run=V7,result="crossed")); self.assertEqual(r.version,ver)
    def test_historical_disclosure(self):
        r=self.bound(); receipt=r.publication("native",run=V7); ver=r.version; self.assertIsNone(r.publication("native",run=V7,owns=False)); r.enabled=False; self.assertIsNone(r.publication("receipt-only")); r.enabled=True; r.same_epoch=False; self.assertIsNone(r.publication("recovery")); self.assertEqual(r.receipt,receipt); self.assertEqual(r.version,ver)
    def test_recovery_provenance_not_permit(self):
        r=self.bound(); self.assertIsNone(r.publication("receipt-only",permit=True)); self.assertIsNone(r.publication("recovery",permit=False)); self.assertIsNone(r.publication("recovery",context=False,permit=True)); self.assertIsNone(r.publication("caller-mode",permit=True)); receipt=r.publication("recovery",permit=True); ver=r.version; self.assertEqual(r.publication("receipt-only",frontier=False),receipt); self.assertEqual(r.publication("recovery",permit=False,frontier=False),receipt); self.assertIsNone(r.publication("recovery",context=False,permit=True)); self.assertEqual(r.version,ver)

if __name__ == "__main__":
    unittest.main(verbosity=2)
