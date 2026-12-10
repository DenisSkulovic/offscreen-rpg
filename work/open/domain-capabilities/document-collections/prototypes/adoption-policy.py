"""Sequential design discriminator only; no native SQL, ACL, or storage proof."""
from dataclasses import dataclass
import unittest


@dataclass(frozen=True)
class Pin:
    source: str
    edition: int


class Model:
    def __init__(self):
        self.history = {1: (("lore.md", "original"),)}
        self.head = 1
        self.public = True
        self.retired = False
        self.named = {"alice"}
        self.stories = {}

    def adopt(self, story, actor, pin):
        if (self.retired or not (self.public or actor in self.named)
                or pin.source != "source" or pin.edition != self.head
                or story in self.stories):
            raise PermissionError()
        self.stories[story] = (actor, pin)

    def read(self, story, actor, pin):
        if self.stories.get(story) != (actor, pin):
            raise PermissionError()
        return self.history[pin.edition]

    def edit(self, body):
        self.head += 1
        self.history[self.head] = (("lore.md", body),)


class AdoptionTests(unittest.TestCase):
    def setUp(self):
        self.m = Model()
        self.pin = Pin("source", 1)
        self.m.adopt("story", "alice", self.pin)

    def test_edit_preserves_exact_pin(self):
        self.m.edit("new")
        self.assertEqual(self.m.read("story", "alice", self.pin), (("lore.md", "original"),))

    def test_private_and_named_revocation_preserve_adoption(self):
        self.m.public = False
        self.m.named.clear()
        self.assertTrue(self.m.read("story", "alice", self.pin))
        with self.assertRaises(PermissionError):
            self.m.adopt("new", "alice", self.pin)

    def test_retire_blocks_new_but_preserves_existing(self):
        self.m.retired = True
        self.assertTrue(self.m.read("story", "alice", self.pin))
        with self.assertRaises(PermissionError):
            self.m.adopt("new", "bob", self.pin)

    def test_restore_allows_new_adoption(self):
        self.m.retired = True
        self.m.retired = False
        self.m.adopt("new", "bob", self.pin)
        self.assertEqual(self.m.read("new", "bob", self.pin), self.m.read("story", "alice", self.pin))

    def test_wrong_actor_or_story_denied(self):
        for story, actor in [("story", "bob"), ("other", "alice")]:
            with self.assertRaises(PermissionError):
                self.m.read(story, actor, self.pin)

    def test_pin_substitution_denied(self):
        self.m.edit("new")
        for pin in [Pin("source", 2), Pin("foreign", 1)]:
            with self.assertRaises(PermissionError):
                self.m.read("story", "alice", pin)

    def test_stale_public_selection_denied(self):
        self.m.edit("new")
        with self.assertRaises(PermissionError):
            self.m.adopt("new", "bob", self.pin)

    def test_story_authority_revocation_denies_read(self):
        del self.m.stories["story"]
        with self.assertRaises(PermissionError):
            self.m.read("story", "alice", self.pin)


if __name__ == "__main__":
    unittest.main()
