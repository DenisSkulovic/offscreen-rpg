"""Design-only sequential model for checkpoint 05; not runtime authorization or SQL proof."""
from dataclasses import dataclass
import unittest


@dataclass(frozen=True)
class Grant:
    user: str
    role: str
    floor: int


@dataclass(frozen=True)
class Version:
    identity: int
    path: str
    body: str


class Denied(Exception):
    pass


class Conflict(Exception):
    pass


class Model:
    def __init__(self, owner="alice", managed=False):
        self.managed = managed
        self.disabled = False
        self.history = [{}]
        self.grants = {} if managed else {"g0": Grant(owner, "owner", 0)}
        self.public = None
        self.next_id = 1

    @property
    def head(self):
        return len(self.history) - 1

    def fresh_id(self):
        value = self.next_id
        self.next_id += 1
        return value

    def authorize(self, lane, edition, action="read"):
        if self.managed or self.disabled or not 0 <= edition <= self.head:
            raise Denied()
        kind, user, key = lane
        if kind == "public":
            if self.public is None or self.public[0] != key or edition < self.public[1] or action != "read":
                raise Denied()
            return
        grant = self.grants.get(key)
        if kind != "named" or grant is None or grant.user != user or edition < grant.floor:
            raise Denied()
        if action == "admin" and grant.role != "owner":
            raise Denied()
        if action == "write" and grant.role not in ("owner", "editor"):
            raise Denied()

    def read(self, lane, edition):
        self.authorize(lane, edition)
        return dict(self.history[edition])

    def set_public(self, lane, expected, enabled, expected_head=None):
        self.authorize(lane, self.head, "admin")
        actual = self.public[0] if self.public else None
        if actual != expected:
            raise Conflict()
        if enabled and self.public is None:
            if expected_head != self.head:
                raise Conflict()
            self.public = (self.fresh_id(), self.head)
        if not enabled:
            self.public = None
        return self.public[0] if self.public else None

    def grant(self, lane, user, role):
        self.authorize(lane, self.head, "admin")
        if any(g.user == user for g in self.grants.values()):
            raise Conflict()
        key = self.fresh_id()
        self.grants[key] = Grant(user, role, 0 if role == "owner" else self.head)
        return key

    def change_role(self, lane, key, role):
        self.authorize(lane, self.head, "admin")
        g = self.grants[key]
        if g.role == "owner" and role != "owner":
            if sum(x.role == "owner" for x in self.grants.values()) == 1:
                raise Denied()
            del self.grants[key]
            new_key = self.fresh_id()
            self.grants[new_key] = Grant(g.user, role, self.head)
            return new_key
        self.grants[key] = Grant(g.user, role, 0 if role == "owner" else g.floor)
        return key

    def revoke(self, lane, key):
        self.authorize(lane, self.head, "admin")
        if self.grants[key].role == "owner" and sum(g.role == "owner" for g in self.grants.values()) == 1:
            raise Denied()
        del self.grants[key]

    def add(self, lane, doc, path, body):
        self.authorize(lane, self.head, "write")
        rows = dict(self.history[-1])
        if doc in rows:
            raise Conflict()
        rows[doc] = Version(self.fresh_id(), path, body)
        self.history.append(rows)

    def edit(self, lane, doc, expected, body=None, path=None):
        self.authorize(lane, self.head, "write")
        rows = dict(self.history[-1])
        old = rows[doc]
        if old.identity != expected:
            raise Conflict()
        new_body = old.body if body is None else body
        new_path = old.path if path is None else path
        if (new_body, new_path) == (old.body, old.path):
            return old.identity
        new = Version(self.fresh_id(), new_path, new_body)
        rows[doc] = new
        self.history.append(rows)
        return new.identity

    def copy(self, lane, edition, new_owner):
        if not new_owner:
            raise Denied()
        rows = self.read(lane, edition)
        clone = Model(new_owner)
        # Distinct collection-local identity namespace. Native text IDs and stage/commit not modeled.
        clone.history.append({("clone", k): Version(clone.fresh_id(), v.path, v.body) for k, v in rows.items()})
        return clone


def named(user, key):
    return ("named", user, key)


def public(key):
    return ("public", None, key)


class PolicyTests(unittest.TestCase):
    def setUp(self):
        self.m = Model()
        self.a = named("alice", "g0")
        self.m.add(self.a, "d1", "private.md", "secret")
        self.m.edit(self.a, "d1", self.m.history[-1]["d1"].identity, body="safe")

    def open(self):
        return self.m.set_public(self.a, None, True, self.m.head)

    def test_public_floor_and_live_head(self):
        k = self.open()
        self.m.add(self.a, "d2", "later.md", "new")
        self.assertIn("d2", self.m.read(public(k), 3))
        self.assertNotIn("d2", self.m.read(public(k), 2))
        with self.assertRaises(Denied): self.m.read(public(k), 1)

    def test_public_disable_then_reenable(self):
        k = self.open()
        self.m.set_public(self.a, k, False)
        with self.assertRaises(Denied): self.m.read(public(k), 2)
        self.m.add(self.a, "d2", "later.md", "new")
        new = self.open()
        self.assertNotEqual(k, new)
        with self.assertRaises(Denied): self.m.read(public(k), 3)
        with self.assertRaises(Denied): self.m.read(public(new), 2)
        self.assertIn("d2", self.m.read(public(new), 3))

    def test_public_enable_stale_confirmation(self):
        self.m.add(self.a, "d2", "later.md", "new")
        with self.assertRaises(Conflict): self.m.set_public(self.a, None, True, 2)
        self.assertIsNone(self.m.public)

    def test_public_noop_does_not_rotate(self):
        k = self.open()
        self.assertEqual(self.m.set_public(self.a, k, True), k)
        self.assertEqual(self.m.head, 2)

    def test_public_reader_cannot_edit_or_admin(self):
        k = self.open()
        with self.assertRaises(Denied): self.m.add(public(k), "d2", "new.md", "x")
        with self.assertRaises(Denied): self.m.set_public(public(k), k, False)

    def test_named_floor_and_continuous_role(self):
        k = self.m.grant(self.a, "bob", "reader")
        b = named("bob", k)
        self.assertEqual(self.m.read(b, 2)["d1"].body, "safe")
        with self.assertRaises(Denied): self.m.read(b, 1)
        with self.assertRaises(Denied): self.m.add(b, "d2", "b.md", "x")
        self.assertEqual(self.m.change_role(self.a, k, "editor"), k)
        self.m.add(b, "d2", "b.md", "x")
        with self.assertRaises(Denied): self.m.read(b, 1)

    def test_regrant_does_not_revive_old_lane(self):
        k = self.m.grant(self.a, "bob", "reader")
        self.m.revoke(self.a, k)
        self.m.add(self.a, "d2", "b.md", "x")
        new = self.m.grant(self.a, "bob", "reader")
        with self.assertRaises(Denied): self.m.read(named("bob", k), 3)
        with self.assertRaises(Denied): self.m.read(named("bob", new), 2)

    def test_public_and_named_no_implicit_fallback(self):
        k = self.open()
        n = self.m.grant(self.a, "bob", "reader")
        self.m.set_public(self.a, k, False)
        self.assertTrue(self.m.read(named("bob", n), 2))
        with self.assertRaises(Denied): self.m.read(public(k), 2)

    def test_multiple_owners_and_last_owner(self):
        b = self.m.grant(self.a, "bob", "owner")
        self.assertEqual(self.m.read(named("bob", b), 1)["d1"].body, "secret")
        self.m.revoke(named("bob", b), "g0")
        with self.assertRaises(Denied): self.m.revoke(named("bob", b), b)
        with self.assertRaises(Denied): self.m.change_role(named("bob", b), b, "reader")

    def test_owner_demotion_rotates_lane(self):
        b = self.m.grant(self.a, "bob", "owner")
        new = self.m.change_role(self.a, b, "reader")
        self.m.change_role(self.a, new, "owner")
        with self.assertRaises(Denied): self.m.read(named("bob", b), 1)
        self.assertTrue(self.m.read(named("bob", new), 1))

    def test_wrong_principal_and_editor_admin(self):
        b = self.m.grant(self.a, "bob", "editor")
        with self.assertRaises(Denied): self.m.read(named("eve", b), 2)
        with self.assertRaises(Denied): self.m.grant(named("bob", b), "eve", "owner")

    def test_document_cas_independent_and_metadata_conflict(self):
        v = self.m.read(self.a, 2)["d1"].identity
        self.m.add(self.a, "d2", "b.md", "x")
        w = self.m.edit(self.a, "d1", v, path="folder/renamed.md")
        with self.assertRaises(Conflict): self.m.edit(self.a, "d1", v, body="stale")
        self.assertEqual(self.m.read(self.a, 2)["d1"].path, "private.md")
        self.assertEqual(self.m.edit(self.a, "d1", w, body="safe"), w)
        self.assertEqual(self.m.head, 4)

    def test_body_aba_does_not_restore_version_identity(self):
        v = self.m.read(self.a, 2)["d1"].identity
        w = self.m.edit(self.a, "d1", v, body="other")
        x = self.m.edit(self.a, "d1", w, body="safe")
        self.assertNotEqual(v, x)
        with self.assertRaises(Conflict): self.m.edit(self.a, "d1", v, body="stale")

    def test_independent_copy_survives_revocation(self):
        k = self.open()
        clone = self.m.copy(public(k), 2, "bob")
        self.m.set_public(self.a, k, False)
        self.assertEqual(clone.read(named("bob", "g0"), 1)[("clone", "d1")].body, "safe")
        self.assertFalse(clone.read(named("bob", "g0"), 0))
        self.assertIsNone(clone.public)
        with self.assertRaises(Denied): self.m.copy(public(k), 2, "bob")

    def test_managed_and_disabled_refuse_ordinary_routes(self):
        managed = Model(managed=True)
        with self.assertRaises(Denied): managed.read(self.a, 0)
        with self.assertRaises(Denied): managed.add(self.a, "d1", "notes.md", "x")
        with self.assertRaises(Denied): managed.copy(self.a, 0, "alice")
        k = self.open()
        self.m.disabled = True
        with self.assertRaises(Denied): self.m.read(self.a, 2)
        with self.assertRaises(Denied): self.m.read(public(k), 2)


if __name__ == "__main__":
    unittest.main()
