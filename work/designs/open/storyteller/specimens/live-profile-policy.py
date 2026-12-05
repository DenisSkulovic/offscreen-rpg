"""Sequential design witness, NOT production authorization, SQL, or native storage.
Integers stand for private ordinals; IDs stand for trusted persisted lane epochs.
The optional durable-use branch models an unratified policy, not current rights.
"""
from dataclasses import dataclass
import unittest


@dataclass(frozen=True)
class Grant:
    epoch: int
    role: str
    floor: int


@dataclass(frozen=True)
class Assignment:
    profile: str
    story: str
    revision: int
    lane: tuple
    durable: bool


class Profile:
    def __init__(self, identity='source', body='first', owner='alice'):
        self.identity = identity
        self.revisions = [body]
        self.counter = 0
        self.grants = {owner: Grant(self.epoch(), 'owner', 1)}
        self.public = None
        self.active = True
        self.origin = None

    @property
    def head(self):
        return len(self.revisions)

    def epoch(self):
        self.counter += 1
        return self.counter

    def owner(self, actor):
        return actor in self.grants and self.grants[actor].role == 'owner'

    def grant(self, actor, user, role):
        assert self.owner(actor) and role in ('owner', 'editor', 'reader')
        old = self.grants.get(user)
        if old and old.role == 'owner' and role != 'owner':
            assert sum(g.role == 'owner' for g in self.grants.values()) > 1
        # No read-access interruption for continuous role changes.
        floor = 1 if role == 'owner' else self.head if not old or old.role == 'owner' else old.floor
        self.grants[user] = Grant(old.epoch if old else self.epoch(), role, floor)

    def revoke(self, actor, user):
        assert self.owner(actor)
        if self.owner(user):
            assert sum(g.role == 'owner' for g in self.grants.values()) > 1
        del self.grants[user]

    def set_public(self, actor, enabled):
        assert self.owner(actor)
        if enabled and self.public is None:
            self.public = (self.epoch(), self.head)
        elif not enabled:
            self.public = None

    def save(self, actor, expected, body):
        assert self.active and actor in self.grants and self.grants[actor].role in ('owner', 'editor')
        assert expected == self.head
        if self.revisions[-1] != body:
            self.revisions.append(body)
        return self.head

    def select(self, actor, revision):
        assert self.active and 1 <= revision <= self.head
        g = self.grants.get(actor)
        if g and revision >= g.floor:
            return ('named', actor, g.epoch)
        assert self.public is not None and revision == self.head
        return ('public', self.public[0])

    def adopt(self, actor, story, revision, durable=False):
        assert actor is not None
        return Assignment(self.identity, story, revision, self.select(actor, revision), durable)

    def use(self, assignment, story, story_authorized, durable_policy=False):
        if not story_authorized or assignment.story != story or assignment.profile != self.identity or not self.active:
            return False
        if not 1 <= assignment.revision <= self.head:
            return False
        if assignment.lane[0] == 'named':
            _, user, epoch = assignment.lane
            g = self.grants.get(user)
            if g and g.epoch == epoch and assignment.revision >= g.floor:
                return True
        elif self.public and self.public[0] == assignment.lane[1] and assignment.revision >= self.public[1]:
            return True
        return durable_policy and assignment.durable

    def clone(self, actor, revision, new_id):
        assert actor is not None and new_id != self.identity
        self.select(actor, revision)
        result = Profile(new_id, self.revisions[revision - 1], actor)
        result.origin = (self.identity, revision)
        return result


class Cases(unittest.TestCase):
    def setUp(self):
        self.p = Profile()

    def test_public_live_not_old_history(self):
        self.p.save('alice', 1, 'second')
        self.p.set_public('alice', True)
        self.assertEqual(self.p.select(None, 2)[0], 'public')
        self.p.save('alice', 2, 'third')
        self.assertEqual(self.p.select(None, 3)[0], 'public')
        with self.assertRaises(AssertionError): self.p.select(None, 2)
        with self.assertRaises(AssertionError): self.p.select(None, 1)

    def test_public_and_reader_never_edit(self):
        self.p.set_public('alice', True)
        self.p.grant('alice', 'bob', 'reader')
        for actor in (None, 'stranger', 'bob'):
            with self.assertRaises(AssertionError): self.p.save(actor, 1, 'unauthorized')

    def test_named_history_floor(self):
        self.p.save('alice', 1, 'second')
        self.p.grant('alice', 'bob', 'reader')
        self.p.save('alice', 2, 'third')
        self.assertEqual(self.p.select('bob', 2)[0], 'named')
        with self.assertRaises(AssertionError): self.p.select('bob', 1)

    def test_same_public_epoch_use_old_pin(self):
        self.p.set_public('alice', True)
        a = self.p.adopt('bob', 'story', 1)
        self.p.save('alice', 1, 'new')
        self.assertTrue(self.p.use(a, 'story', True))
        with self.assertRaises(AssertionError): self.p.select('bob', 1)

    def test_public_epoch_reenable_not_revive_assignment(self):
        self.p.set_public('alice', True)
        a = self.p.adopt('bob', 'story', 1)
        self.p.set_public('alice', False)
        self.assertFalse(self.p.use(a, 'story', True))
        self.p.set_public('alice', True)
        self.assertFalse(self.p.use(a, 'story', True))

    def test_named_regrant_not_revive_assignment(self):
        self.p.grant('alice', 'bob', 'reader')
        a = self.p.adopt('bob', 'story', 1)
        self.p.revoke('alice', 'bob')
        self.p.grant('alice', 'bob', 'reader')
        self.assertFalse(self.p.use(a, 'story', True))

    def test_last_owner_and_equal_owner(self):
        with self.assertRaises(AssertionError): self.p.revoke('alice', 'alice')
        self.p.grant('alice', 'bob', 'owner')
        self.p.revoke('bob', 'alice')
        with self.assertRaises(AssertionError): self.p.grant('bob', 'bob', 'editor')
        self.assertTrue(self.p.owner('bob'))

    def test_owner_promotion_demotion_floor(self):
        self.p.save('alice', 1, 'second')
        self.p.grant('alice', 'bob', 'reader')
        self.p.grant('alice', 'bob', 'owner')
        self.assertEqual(self.p.select('bob', 1)[0], 'named')
        self.p.grant('alice', 'bob', 'editor')
        with self.assertRaises(AssertionError): self.p.select('bob', 1)
        with self.assertRaises(AssertionError): self.p.grant('bob', 'bob', 'owner')

    def test_clone_is_independent_private(self):
        self.p.set_public('alice', True)
        copy = self.p.clone('bob', 1, 'copy')
        self.p.set_public('alice', False)
        self.p.save('alice', 1, 'changed')
        self.assertTrue(copy.owner('bob'))
        self.assertIsNone(copy.public)
        self.assertEqual(copy.revisions, ['first'])
        self.assertEqual(copy.origin, ('source', 1))
        with self.assertRaises(AssertionError): copy.select('alice', 1)

    def test_optional_durable_use_does_not_grant_general_access(self):
        self.p.set_public('alice', True)
        a = self.p.adopt('bob', 'story', 1, durable=True)
        self.p.set_public('alice', False)
        self.assertFalse(self.p.use(a, 'story', True))
        self.assertTrue(self.p.use(a, 'story', True, durable_policy=True))
        self.assertFalse(self.p.use(a, 'other-story', True, durable_policy=True))
        self.assertFalse(self.p.use(a, 'story', False, durable_policy=True))
        self.assertFalse(Profile('other').use(a, 'story', True, durable_policy=True))
        with self.assertRaises(AssertionError): self.p.select('bob', 1)
        with self.assertRaises(AssertionError): self.p.clone('bob', 1, 'new')

    def test_no_retroactive_durable_use(self):
        self.p.set_public('alice', True)
        a = self.p.adopt('bob', 'story', 1)
        self.p.set_public('alice', False)
        self.assertFalse(self.p.use(a, 'story', True, durable_policy=True))

    def test_save_cas_sequential(self):
        self.p.grant('alice', 'bob', 'editor')
        self.p.save('bob', 1, 'second')
        with self.assertRaises(AssertionError): self.p.save('alice', 1, 'lost update')
        self.assertEqual(self.p.revisions[-1], 'second')


if __name__ == '__main__':
    unittest.main(verbosity=2)
