"""Design-only reference model, not PostgreSQL/production authorization proof."""
import json
import unittest


def units(s):
    return len(s.encode('utf-16-le')) // 2


def exact_slice(s, start, end):
    b = s.encode('utf-16-le')
    if not 0 <= start <= end <= len(b) // 2:
        raise ValueError('range')
    return b[start * 2:end * 2].decode('utf-16-le')


def literal_ranges(s, q):
    if not q:
        raise ValueError('empty literal')
    start = 0
    while True:
        i = s.find(q, start)
        if i < 0:
            return
        yield units(s[:i]), units(s[:i + len(q)])
        start = i + 1  # overlapping exact matches


def overlay(base, changes):
    """Model only: changes keyed by trusted logical doc identity, None = proposed delete."""
    return {k: v for k, v in (base | changes).items() if v is not None}


def eligible_rank(rows, allowed):
    return sorted((r for r in rows if r[0] in allowed), key=lambda r: (-r[1], r[0]))


def page_size(obj):
    # Python JSON surrogate/escaping differs from actual SDK assembly; rough payload check only.
    return len(json.dumps(obj, ensure_ascii=False, separators=(',', ':')).encode())


class Model(unittest.TestCase):
    def test_exact_unicode(self):
        text = '\ufeffA🦉\r\ne\u0301\x00'
        self.assertEqual(exact_slice(text, 2, 4), '🦉')
        self.assertEqual(exact_slice(text, 4, 6), '\r\n')
        self.assertEqual(exact_slice(text, 6, 9), 'e\u0301\x00')

    def test_split_surrogate(self):
        with self.assertRaises(UnicodeDecodeError):
            exact_slice('A🦉B', 1, 2)

    def test_bad_range(self):
        with self.assertRaises(ValueError):
            exact_slice('abc', 0, 4)

    def test_literal_not_wildcard(self):
        self.assertEqual(list(literal_ranges('ab%_ab', '%_')), [(2, 4)])

    def test_overlap(self):
        self.assertEqual(list(literal_ranges('aaaa', 'aa')), [(0, 2), (1, 3), (2, 4)])

    def test_literal_unicode(self):
        self.assertEqual(list(literal_ranges('🦉mara\r\nMara', 'Mara')), [(8, 12)])

    def test_empty_query(self):
        with self.assertRaises(ValueError):
            list(literal_ranges('abc', ''))

    def test_working_overlay(self):
        base = {'a': ('v1', 'old'), 'b': ('v2', 'gone')}
        changes = {'a': ('stamp1', 'renamed'), 'b': None, 'c': ('stamp2', 'new')}
        self.assertEqual(overlay(base, changes), {'a': ('stamp1', 'renamed'), 'c': ('stamp2', 'new')})
        self.assertEqual(base['a'], ('v1', 'old'))
        self.assertIn('b', base)

    def test_hidden_rank_no_influence(self):
        visible = [('v1', 1), ('v2', 2)]
        self.assertEqual(eligible_rank(visible + [('foreign', 999)], {'v1', 'v2'}), eligible_rank(visible, {'v1', 'v2'}))

    def test_payload_bound(self):
        hit = {'view':'story', 'document':'d'*36, 'version':'v'*36, 'path':'characters/mara.md', 'range':[12, 132], 'excerpt':'a'*120}
        page = {'hits':[hit]*5,'nextCursor':'c'*120,'coverage':'complete'}
        self.assertLess(page_size(page), 4096)
        self.assertGreater(page_size({'hits':[hit]*30}), 4096)
        self.assertGreater(page_size({'excerpt':'"\\'*120}), 240)


if __name__ == '__main__':
    unittest.main()
