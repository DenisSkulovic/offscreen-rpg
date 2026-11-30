#!/usr/bin/env python3
"""Offline design specimen, NOT D02 code, SQL plan proof or DTO validation."""
import hashlib
import json
import subprocess
import unicodedata


def main():
    paths = ["lore/a.md", "lore/é.md", "lore/\ue000.md", "lore/𐀀.md",
             "lore/𐀀/child.md", "lore.md", "lore0/a.md", "lore-other/a.md"]
    assert all(unicodedata.is_normalized("NFC", p) for p in paths)
    for prefix in ("lore", "lore/𐀀", "missing"):
        lower, upper = (prefix + "/").encode(), (prefix + "0").encode()
        expected = sorted(p for p in paths if p.startswith(prefix + "/"))
        actual = sorted(p for p in paths if lower <= p.encode() < upper)
        assert actual == expected
    assert "\ue000".encode() < "𐀀".encode()
    assert "\ue000".encode("utf-16-be") > "𐀀".encode("utf-16-be")
    body = "xé𐀀\n"
    assert len(body) == 4 and len(body.encode()) == 8
    assert body[2:3] == "𐀀"
    assert not unicodedata.is_normalized("NFC", "e\u0301")
    # Representative root commitment with empty genesis delta, not an authorized root.
    root = ["library.root.v1", "00000000-0000-4000-8000-000000000001",
            "00000000-0000-4000-8000-000000000002", 0, None, "story",
            "00000000-0000-4000-8000-000000000003", 0, []]
    scope = ["owner-fixture", "00000000-0000-4000-8000-000000000004",
             "00000000-0000-4000-8000-000000000005", "00000000-0000-4000-8000-000000000006"]
    mutation = ["library.mutation.v1", scope, "00000000-0000-4000-8000-000000000007",
                "00000000-0000-4000-8000-000000000008", 0,
                ["create-scratch", "A note", 'é 𐀀 e\u0301\n"\\\t']]
    def uuid(n):
        return f"00000000-0000-4000-8000-{n:012d}"
    def ref(n):
        return [uuid(n), "a" * 64]
    r = [uuid(1), uuid(2), "b" * 64, "library.root.v1"]
    view = [r, ref(9)]
    handle = [view, uuid(10), uuid(11)]
    evidence = [handle, "supports", "markdown.v1", 2, 1, uuid(12),
                hashlib.sha256("𐀀".encode()).hexdigest()]
    grants = [[uuid(10), uuid(13), 1, uuid(14), 1]]
    seal = ["library.seal.v1", uuid(15), scope, view, uuid(7), 1,
            ref(16), grants, [], [evidence]]
    namespace = ["library.namespace.v1", uuid(19), "http://storage.fixture:8333",
                 "us-east-1", "library-fixture-a", True, ""]
    namespace_digest = hashlib.sha256(json.dumps(namespace, ensure_ascii=False,
        separators=(",", ":")).encode()).hexdigest()
    reference = ["library.reference-prepare.v1", uuid(17), "author-fixture",
                 uuid(1), uuid(3), "world", "c" * 64, namespace_digest, None, r, uuid(18),
                 "World edition", []]
    opening = ["library.opening.v1", scope[0], uuid(23), scope[1], scope[2],
               scope[3], uuid(24), "d" * 64, namespace_digest, r, ref(9), grants]
    vectors = [root, mutation, seal, reference, namespace, opening]
    # Python encoding cross-check is only for this restricted string/integer/array specimen.
    raw = json.dumps(vectors, ensure_ascii=False, separators=(",", ":")).encode()
    result = subprocess.run(["node", "-e", """const fs=require('node:fs');
const crypto=require('node:crypto');
const v=JSON.parse(fs.readFileSync(0,'utf8'));
process.stdout.write(JSON.stringify(v.map(x=>{
const bytes=Buffer.from(JSON.stringify(x),'utf8');
return [bytes.toString('hex'),crypto.createHash('sha256').update(bytes).digest('hex')];
})));"""], input=raw, capture_output=True, check=True)
    observed = json.loads(result.stdout)
    for index, value in enumerate(vectors):
        payload = json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()
        digest = hashlib.sha256(payload).hexdigest()
        assert observed[index] == [payload.hex(), digest]
        print(value[0], digest)
    changed = list(root)
    changed[0] = "library.root.v2"
    assert hashlib.sha256(json.dumps(changed, separators=(",", ":")).encode()).hexdigest() != observed[0][1]
    # H01: commitment binds the complete request before first reservation.
    def digest(value):
        return hashlib.sha256(json.dumps(value, ensure_ascii=False,
            separators=(",", ":")).encode()).hexdigest()
    for index, value in [(1, ["other-owner", *scope[1:]]), (2, uuid(20)),
                         (3, uuid(21)), (4, 1),
                         (5, ["create-scratch", "A note", "substituted body"])]:
        altered = list(mutation)
        altered[index] = value
        assert digest(altered) != observed[1][1]
    # H03: a different valid descriptor cannot satisfy original binding identity.
    for index, value in [(1, uuid(22)), (2, "http://other.fixture:8333"),
                         (4, "library-fixture-b")]:
        altered = list(namespace)
        altered[index] = value
        assert digest(altered) != namespace_digest
        changed_ref = list(reference)
        changed_ref[7] = digest(altered)
        assert digest(changed_ref) != observed[3][1]
        changed_opening = list(opening)
        changed_opening[8] = digest(altered)
        assert digest(changed_opening) != observed[5][1]
    # Retained-row logical upper bounds; no SQL/native/storage-size proof.
    operation = sum([32*160, 32*64, 16*4, 64, 512, 1024, 16, 512, 9*4, 9*64, 4])
    opening = sum([2048, 8, 512, 32*4, 32*64, 8, 4*4, 4*4, 4])
    reference_rows = sum([2048, 8, 512, 32*4, 32*64, 4, 4])
    assert (operation, opening, reference_rows) == (9976, 4788, 4752)
    assert operation <= 16*1024 and max(opening, reference_rows) <= 8*1024
    assert 12*16 + 8*8 == 256
    assert 4*32 + 4*32 + 12*33 == 652 <= 1024
    assert 1024*1_114_112 == 1_140_850_688
    fixture = sum([8*16, 128*16, 20*2048, 4*64, 12*64, 12*32*4,
                   12*64*16, 12*512, 12*32, 12*16])
    assert fixture == 64704 <= 64*1024
    changed_seal = json.loads(json.dumps(seal))
    changed_seal[-1][0][4] += 1
    assert hashlib.sha256(json.dumps(changed_seal, ensure_ascii=False,
        separators=(",", ":")).encode()).hexdigest() != observed[2][1]
    print(f"PASS logical accounting: operation={operation} KiB opening={opening} KiB reference={reference_rows} KiB external fixture={fixture} KiB")
    print("PASS: prefix interval, UTF-8 vs UTF-16 ordering, scalar range, six cross-encoded fixed tuples, changed mutation and namespace discriminators")


if __name__ == "__main__":
    main()
