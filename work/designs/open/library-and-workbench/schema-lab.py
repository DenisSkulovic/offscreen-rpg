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
    vectors = [root, mutation]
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
    print("PASS: prefix interval, UTF-8 vs UTF-16 ordering, scalar range, two independent fixed-tuple encodings")


if __name__ == "__main__":
    main()
