"""LIB-D01 design-only sequential policy specimen. No repository imports or IO.
Models authorization and exact edition visibility, not SQL, identity verification,
concurrency, network disclosure, object storage, production code or performance.
"""
from dataclasses import dataclass
import unittest


@dataclass
class Grant:
    user: str
    role: str
    doc: str | None
    floor: int
    active: bool = True


@dataclass
class Release:
    edition: int
    doc: str | None
    active: bool = True


class Model:
    def __init__(self):
        self.views = {0: {}, 1: {'a': 'old private', 'b': 'language v1'},
                      2: {'a': 'clean', 'b': 'language v2'},
                      3: {'a': 'new draft', 'b': 'language v2', 'c': 'unreleased'}}
        self.grants = {'owner': Grant('alice', 'owner', None, 0),
                       'reader': Grant('bob', 'reader', None, 2),
                       'editor': Grant('carol', 'editor', None, 2),
                       'direct': Grant('diana', 'editor', 'b', 2)}
        self.releases = {'public2': Release(2, None), 'doc2': Release(2, 'b')}
        self.disabled = False
        self.managed = False

    @property
    def head(self):
        return max(self.views)

    def read(self, user, lane, key, edition, doc=None):
        # doc=None requests the full collection, NOT just an arbitrary visible subset.
        if self.disabled or self.managed or edition not in self.views:
            return None
        if lane == 'named':
            g = self.grants.get(key)
            if not g or not g.active or g.user != user or edition < g.floor:
                return None
            if g.doc is not None and g.doc != doc:
                return None
        elif lane == 'public':
            r = self.releases.get(key)
            if not r or not r.active or r.edition != edition:
                return None
            if r.doc is not None and r.doc != doc:
                return None
        else:
            return None
        return dict(self.views[edition]) if doc is None else self.views[edition].get(doc)

    def edit_body(self, user, key, doc, expected, body):
        g = self.grants.get(key)
        if (self.managed or self.disabled or not g or not g.active or g.user != user
                or g.role not in ('owner', 'editor') or (g.doc is not None and g.doc != doc)
                or doc not in self.views[self.head] or self.views[self.head][doc] != expected):
            return False
        # Simplification: fixture text stands for the exact revision identity.
        new = dict(self.views[self.head]); new[doc] = body
        self.views[self.head + 1] = new
        return True

    def change_role(self, owner_key, target_key, role):
        actor, target = self.grants.get(owner_key), self.grants.get(target_key)
        if (self.disabled or self.managed or not actor or not actor.active or actor.role != 'owner'
                or not target or not target.active or target.doc is not None
                or role not in ('owner', 'editor', 'reader', 'revoke')):
            return False
        owners = sum(g.active and g.role == 'owner' and g.doc is None for g in self.grants.values())
        if target.role == 'owner' and role != 'owner' and owners == 1:
            return False
        if role == 'revoke':
            target.active = False
        else:
            if target.role == 'owner' and role != 'owner':
                target.floor = self.head
            if role == 'owner':
                target.floor = 0
            target.role = role
        return True

    def grant(self, owner_key, key, user, role, doc=None):
        actor = self.grants.get(owner_key)
        if (self.disabled or self.managed or not actor or not actor.active or actor.role != 'owner'
                or key in self.grants or role not in ('owner', 'editor', 'reader')
                or (doc is not None and (role == 'owner' or doc not in self.views[self.head]))
                or any(g.active and g.user == user and g.doc == doc for g in self.grants.values())):
            return False
        self.grants[key] = Grant(user, role, doc, 0 if role == 'owner' else self.head)
        return True


class PolicyTests(unittest.TestCase):
    def setUp(self): self.m = Model()

    def test_owner_history(self):
        self.assertEqual(self.m.read('alice', 'named', 'owner', 1, 'a'), 'old private')

    def test_new_reader_history_floor(self):
        self.assertIsNone(self.m.read('bob', 'named', 'reader', 1, 'a'))
        self.assertEqual(self.m.read('bob', 'named', 'reader', 2, 'a'), 'clean')
        self.assertEqual(self.m.read('bob', 'named', 'reader', 3, 'a'), 'new draft')

    def test_public_exact_release(self):
        self.assertEqual(self.m.read(None, 'public', 'public2', 2, 'a'), 'clean')
        for edition in (0, 1, 3):
            self.assertIsNone(self.m.read(None, 'public', 'public2', edition))
        self.assertIsNone(self.m.read(None, 'public', 'public2', 2, 'c'))

    def test_document_grant_not_collection_grant(self):
        self.assertEqual(self.m.read('diana', 'named', 'direct', 2, 'b'), 'language v2')
        self.assertIsNone(self.m.read('diana', 'named', 'direct', 2))
        self.assertIsNone(self.m.read('diana', 'named', 'direct', 2, 'a'))
        self.assertIsNone(self.m.read('diana', 'named', 'direct', 1, 'b'))

    def test_direct_public_release_not_collection(self):
        self.assertEqual(self.m.read(None, 'public', 'doc2', 2, 'b'), 'language v2')
        self.assertIsNone(self.m.read(None, 'public', 'doc2', 2))
        self.assertIsNone(self.m.read(None, 'public', 'doc2', 2, 'a'))

    def test_named_id_not_credential(self):
        self.assertIsNone(self.m.read('eve', 'named', 'owner', 1, 'a'))
        self.assertIsNone(self.m.read(None, 'named', 'owner', 1, 'a'))

    def test_public_replacement_and_withdrawal(self):
        self.m.releases['public3'] = Release(3, None)
        self.assertEqual(self.m.read(None, 'public', 'public2', 2, 'a'), 'clean')
        self.m.releases['public2'].active = False
        self.assertIsNone(self.m.read(None, 'public', 'public2', 2, 'a'))
        self.assertEqual(self.m.read(None, 'public', 'public3', 3, 'a'), 'new draft')
        self.assertIsNone(self.m.read('alice', 'public', 'public2', 2, 'a'))
        self.assertEqual(self.m.read('alice', 'named', 'owner', 2, 'a'), 'clean')

    def test_regrant_cannot_resurrect_old_binding(self):
        self.assertTrue(self.m.change_role('owner', 'reader', 'revoke'))
        self.assertTrue(self.m.grant('owner', 'new-reader', 'bob', 'reader'))
        self.assertIsNone(self.m.read('bob', 'named', 'reader', 2, 'a'))
        self.assertIsNone(self.m.read('bob', 'named', 'new-reader', 2, 'a'))
        self.assertEqual(self.m.read('bob', 'named', 'new-reader', 3, 'a'), 'new draft')

    def test_no_public_or_reader_edit(self):
        self.assertFalse(self.m.edit_body(None, 'public2', 'a', 'new draft', 'attack'))
        self.assertFalse(self.m.edit_body('bob', 'reader', 'a', 'new draft', 'attack'))
        self.assertEqual(self.m.head, 3)

    def test_direct_editor_body_cas_and_immutable_history(self):
        self.assertFalse(self.m.edit_body('diana', 'direct', 'a', 'new draft', 'attack'))
        self.assertTrue(self.m.edit_body('diana', 'direct', 'b', 'language v2', 'language v3'))
        self.assertFalse(self.m.edit_body('diana', 'direct', 'b', 'language v2', 'stale'))
        self.assertEqual(self.m.read('diana', 'named', 'direct', 4, 'b'), 'language v3')
        self.assertEqual(self.m.read(None, 'public', 'doc2', 2, 'b'), 'language v2')

    def test_last_owner_and_demotion(self):
        self.assertFalse(self.m.change_role('owner', 'owner', 'revoke'))
        self.assertTrue(self.m.grant('owner', 'owner2', 'eve', 'owner'))
        self.assertTrue(self.m.change_role('owner2', 'owner', 'reader'))
        self.assertFalse(self.m.change_role('owner2', 'owner2', 'revoke'))
        self.assertIsNone(self.m.read('alice', 'named', 'owner', 2, 'a'))
        self.assertEqual(self.m.read('alice', 'named', 'owner', 3, 'a'), 'new draft')

    def test_editor_cannot_grant(self):
        self.assertFalse(self.m.grant('editor', 'attack', 'carol', 'owner'))
        self.assertFalse(self.m.change_role('editor', 'editor', 'owner'))
        self.assertFalse(self.m.grant('owner', 'bad', 'eve', 'owner', 'b'))

    def test_independent_direct_grant_survives_member_revoke(self):
        self.assertTrue(self.m.grant('owner', 'bob-direct', 'bob', 'reader', 'b'))
        self.assertTrue(self.m.change_role('owner', 'reader', 'revoke'))
        self.assertIsNone(self.m.read('bob', 'named', 'reader', 3))
        self.assertEqual(self.m.read('bob', 'named', 'bob-direct', 3, 'b'), 'language v2')

    def test_managed_and_disabled_refuse_ordinary_operations(self):
        for flag in ('managed', 'disabled'):
            setattr(self.m, flag, True)
            self.assertIsNone(self.m.read('alice', 'named', 'owner', 3))
            self.assertIsNone(self.m.read(None, 'public', 'public2', 2))
            self.assertFalse(self.m.edit_body('alice', 'owner', 'a', 'new draft', 'attack'))
            self.assertFalse(self.m.grant('owner', 'extra', 'eve', 'owner'))
            setattr(self.m, flag, False)


if __name__ == '__main__':
    unittest.main(verbosity=2)
