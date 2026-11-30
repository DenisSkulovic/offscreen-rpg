#!/usr/bin/env python3
"""D06 design-only fault model. Fake transactions and verified native evidence.
Not application code, not a Temporal/PostgreSQL test, no external IO.
"""
from dataclasses import dataclass, field
import unittest


@dataclass(frozen=True)
class Start:
    namespace: str = 'ns-1'
    workflow: str = 'mission-1'
    queue: str = 'narrative-test'
    kind: str = 'fixture-v1'
    capture: str = 'capture-1'


@dataclass
class Spine:
    expected: Start = field(default_factory=Start)
    lease: int = 0
    arm_token: int | None = None
    run: str | None = None
    sent: bool = False  # process-local one-shot modeled here; NOT recoverable send permission
    acked: bool = False
    state: str = 'admitted'
    invokes: dict = field(default_factory=dict)
    delivery: tuple | None = None
    result: tuple | None = None
    receipt: tuple | None = None
    effect_count: int = 0
    publish_count: int = 0

    def claim(self):
        self.lease += 1
        return self.lease

    def arm(self, lease, *, confirmed=True):
        if lease != self.lease or self.arm_token is not None or self.state != 'admitted':
            return None
        self.arm_token = lease
        return lease if confirmed else None

    def start(self, token):
        if token is None or token != self.arm_token or token != self.lease or self.sent:
            return False
        self.sent = True
        return True

    def bind(self, observed, run, *, active=True, positive=True):
        # Fake positive evidence, NOT verification of native history or authentication.
        if not positive or not run or observed != self.expected or self.arm_token is None:
            return False
        if self.run is not None:
            return self.run == run
        if not active or self.state not in ('admitted', 'uncertain'):
            return False
        self.run = run
        self.state = 'running'
        return True

    def missing(self):
        if self.arm_token is not None and self.run is None:
            self.state = 'uncertain'

    def ack(self, lease):
        if lease != self.lease or self.run is None or self.acked:
            return False
        self.acked = True
        return True

    def gate(self, run):
        return self.run is not None and self.run == run and self.state == 'running'

    def invoke(self, run, coord, request):
        if not self.gate(run) or self.delivery is not None:
            return False
        if coord in self.invokes:
            return self.invokes[coord] == request
        self.invokes[coord] = request
        self.effect_count += 1
        return True

    def freeze(self, run, ident, preparation, candidate, observations):
        proposed = (run, ident, preparation, candidate, observations)
        if not self.gate(run):
            return False
        if self.delivery is None:
            self.delivery = proposed
        return self.delivery == proposed

    def seal(self, delivery, body, seal):
        if self.state != 'running' or self.delivery is None or self.delivery != delivery:
            return False
        proposed = (delivery, body, seal)
        if self.result is None:
            self.result = proposed
        return self.result == proposed

    def publish(self, result, *, frontier=True, commit=True):
        if self.receipt is not None:
            return self.receipt if self.receipt[0] == result else None
        if self.state != 'running' or self.result is None or self.result != result or not frontier:
            return None
        if not commit:  # simulated atomic rollback
            return None
        self.receipt = (result, 'reserved-scene')
        self.publish_count += 1
        self.state = 'published'
        return self.receipt

    def late_failure(self):
        if self.state != 'published':
            self.state = 'held'


def bound():
    s = Spine()
    lease = s.claim()
    assert s.start(s.arm(lease))
    assert s.bind(s.expected, 'run-1')
    return s


def prepared():
    s = bound()
    assert s.freeze('run-1', 'delivery-1', 'prep-1', 'candidate-1', ('read-1',))
    assert s.seal(s.delivery, 'body-1', 'seal-1')
    return s


class FaultSequences(unittest.TestCase):
    def test_crash_before_arm_allows_successor(self):
        s = Spine(); stale = s.claim(); lease = s.claim()
        self.assertIsNone(s.arm(stale))
        self.assertTrue(s.start(s.arm(lease)))

    def test_crash_after_arm_no_second_send_even_if_missing(self):
        s = Spine(); s.arm(s.claim()); s.missing()
        self.assertIsNone(s.arm(s.claim())); self.assertFalse(s.ack(s.lease))
        self.assertEqual(s.state, 'uncertain'); self.assertEqual(s.effect_count, 0)

    def test_arm_commit_unknown_no_send_permission(self):
        s = Spine(); token = s.arm(s.claim(), confirmed=False)
        self.assertFalse(s.start(token)); self.assertIsNone(s.arm(s.claim()))

    def test_lost_start_ack_reconcile_exact_run(self):
        s = Spine(); lease = s.claim(); self.assertTrue(s.start(s.arm(lease)))
        self.assertFalse(s.gate('run-1')); self.assertFalse(s.invoke('run-1', 1, 'read'))
        s.missing(); successor = s.claim()
        self.assertTrue(s.bind(s.expected, 'run-1'))
        self.assertFalse(s.ack(lease)); self.assertTrue(s.ack(successor))
        self.assertTrue(s.gate('run-1')); self.assertFalse(s.gate('run-2'))

    def test_duplicate_or_wrong_history_never_binds(self):
        s = Spine(); s.arm(s.claim())
        self.assertFalse(s.bind(s.expected, 'run-1', positive=False))
        self.assertFalse(s.bind(Start(capture='wrong'), 'run-1'))
        self.assertFalse(s.bind(Start(namespace='wrong'), 'run-1'))
        self.assertFalse(s.ack(s.lease)); self.assertIsNone(s.run)

    def test_bound_run_cannot_be_replaced(self):
        s = bound(); self.assertFalse(s.bind(s.expected, 'run-2'))
        self.assertTrue(s.bind(s.expected, 'run-1'))
        self.assertIsNone(s.arm(s.claim()))

    def test_stale_authority_prevents_binding(self):
        s = Spine(); s.arm(s.claim())
        self.assertFalse(s.bind(s.expected, 'run-1', active=False))
        self.assertFalse(s.gate('run-1'))

    def test_invocation_replay_conflict(self):
        s = bound(); self.assertTrue(s.invoke('run-1', 1, 'read'))
        self.assertTrue(s.invoke('run-1', 1, 'read'))
        self.assertFalse(s.invoke('run-1', 1, 'write')); self.assertEqual(s.effect_count, 1)

    def test_crossed_terminal_observations(self):
        s = prepared(); original = s.delivery
        self.assertFalse(s.freeze('run-1', 'delivery-1', 'prep-1', 'candidate-1', ('read-2',)))
        self.assertFalse(s.freeze('run-1', 'delivery-2', 'prep-1', 'candidate-1', ('read-1',)))
        self.assertFalse(s.seal(('crossed',), 'body-1', 'seal-1'))
        self.assertEqual(s.delivery, original)
        self.assertFalse(s.invoke('run-1', 2, 'late-write'))

    def test_publication_rollback_stale_and_lost_ack(self):
        s = prepared(); result = s.result
        self.assertIsNone(s.publish(result, frontier=False)); self.assertIsNone(s.publish(result, commit=False))
        self.assertEqual(s.publish_count, 0); self.assertEqual(s.result, result)
        receipt = s.publish(result)
        self.assertEqual(s.publish(result, frontier=False), receipt)
        self.assertIsNone(s.publish(('other',))); self.assertEqual(s.publish_count, 1)
        s.late_failure(); self.assertEqual(s.state, 'published')


if __name__ == '__main__':
    unittest.main(verbosity=2)
