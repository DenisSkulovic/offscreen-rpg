"""Design-only sequential model, not repository SQL, AuthZ or TextVersioning.
Exercise profile-specific identity, metadata revisions and built-in replay.
General collaboration rules remain LIB/central-owned; assume admitted callers.
"""
from dataclasses import dataclass, replace
from unittest import TestCase, main


@dataclass(frozen=True)
class Content:
    name: str
    markdown: str
    description: str = ""
    portrait: str | None = None


@dataclass(frozen=True)
class Revision:
    number: int
    text_generation: int  # stand-in only; real authority is exact native ref
    content: Content


class Refusal(Exception):
    pass


class Profile:
    def __init__(self, identity, content):
        self.identity = identity
        self.revisions = [Revision(1, 1, content)]
        self.receipts = {}

    @property
    def head(self):
        return self.revisions[-1]

    def save(self, op, expected, content):
        payload = (expected, content)
        if op in self.receipts:
            old, result = self.receipts[op]
            if old != payload:
                raise Refusal("operation-conflict")
            return result
        if self.head.number != expected:
            raise Refusal("stale")
        if self.head.content != content:
            generation = self.head.text_generation + (self.head.content.markdown != content.markdown)
            self.revisions.append(Revision(expected + 1, generation, content))
        result = self.head
        self.receipts[op] = (payload, result)
        return result

    def clone(self, revision, new_id):
        if new_id == self.identity:
            raise Refusal("identity-conflict")
        return Profile(new_id, self.revisions[revision - 1].content)


class BuiltIn:
    def __init__(self, identity):
        self.identity = identity
        self.profile = None
        self.manifests = {}  # number -> immutable exact content, original result
        self.active_releases = set()

    def publish(self, version, content):
        if version in self.manifests:
            original, receipt = self.manifests[version]
            if original != content:
                raise Refusal("manifest-conflict")
            return receipt  # observation only; never reactivate
        if version <= max(self.manifests, default=0):
            raise Refusal("stale-manifest")
        if self.profile is None:
            self.profile = Profile(self.identity, content)
        else:
            self.profile.save(("manifest", version), self.profile.head.number, content)
        # Explicit new release identity for this specimen. Production same-revision
        # deduplication semantics remain common-release-policy decisions.
        receipt = (self.profile.head.number, version)
        self.manifests[version] = (content, receipt)
        self.active_releases.add(version)
        return receipt


class ProfileSpecificTests(TestCase):
    def setUp(self):
        self.a = Content("Chronicler", "Quiet prose")
        self.p = Profile("profile-A", self.a)

    def test_metadata_only_revision_distinct_from_text_generation(self):
        saved = self.p.save("rename", 1, replace(self.a, name="New name"))
        self.assertEqual((saved.number, saved.text_generation), (2, 1))
        self.assertEqual(self.p.revisions[0].content, self.a)

    def test_stale_body_edit_cannot_overwrite_rename(self):
        self.p.save("rename", 1, replace(self.a, name="New name"))
        with self.assertRaisesRegex(Refusal, "stale"):
            self.p.save("body", 1, replace(self.a, markdown="New prose"))
        self.assertEqual(self.p.head.content.name, "New name")

    def test_aba_restore_still_changes_profile_version(self):
        self.p.save("rename", 1, replace(self.a, name="New name"))
        self.p.save("restore", 2, self.a)
        self.assertEqual((self.p.head.number, self.p.head.text_generation), (3, 1))
        with self.assertRaisesRegex(Refusal, "stale"):
            self.p.save("stale", 1, replace(self.a, markdown="Other"))

    def test_noop_receipt_replayed_after_newer_head(self):
        original = self.p.save("noop", 1, self.a)
        self.p.save("edit", 1, replace(self.a, markdown="New prose"))
        self.assertEqual(self.p.save("noop", 1, self.a), original)
        self.assertEqual(self.p.head.number, 2)
        with self.assertRaisesRegex(Refusal, "operation-conflict"):
            self.p.save("noop", 2, self.a)

    def test_clone_uses_exact_historical_content_and_independent_identity(self):
        self.p.save("edit", 1, replace(self.a, markdown="New prose"))
        copy = self.p.clone(1, "profile-B")
        self.assertEqual(copy.head.content, self.a)
        self.assertEqual(copy.head.number, 1)
        copy.save("edit", 1, replace(self.a, markdown="Copy prose"))
        self.assertEqual(self.p.head.content.markdown, "New prose")
        self.assertNotEqual(copy.identity, self.p.identity)

    def test_built_in_exact_replay_does_not_restore_head_or_release(self):
        built = BuiltIn("stable-built-in")
        first = built.publish(1, self.a)
        second = built.publish(3, replace(self.a, name="New name"))
        built.active_releases.remove(1)  # authorized withdrawal assumed
        self.assertEqual(built.publish(1, self.a), first)
        self.assertEqual(built.profile.head.number, second[0])
        self.assertNotIn(1, built.active_releases)
        self.assertEqual(built.profile.identity, "stable-built-in")

    def test_built_in_stale_unseen_and_conflicting_replay_refuse(self):
        built = BuiltIn("stable-built-in")
        built.publish(3, self.a)
        with self.assertRaisesRegex(Refusal, "stale-manifest"):
            built.publish(2, self.a)
        with self.assertRaisesRegex(Refusal, "manifest-conflict"):
            built.publish(3, replace(self.a, markdown="changed bytes"))
        self.assertEqual(built.profile.head.number, 1)


if __name__ == "__main__":
    main(verbosity=2)
