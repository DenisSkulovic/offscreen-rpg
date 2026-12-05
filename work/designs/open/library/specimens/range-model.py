#!/usr/bin/env python3
"""Design-only exact UTF-16 offset / UTF-8 page model; not production code."""
import unittest


def page(text, start, budget):
    # Python indexes code points; model JavaScript UTF-16 offsets explicitly.
    if type(start) is not int or type(budget) is not int or not 4 <= budget <= 4096:
        raise ValueError('invalid bound')
    text.encode('utf-8', errors='strict')  # reject lone surrogate
    offsets = [0]
    for char in text:
        offsets.append(offsets[-1] + (2 if ord(char) > 0xffff else 1))
    if start not in offsets:
        raise ValueError('invalid offset')
    begin = offsets.index(start)
    end = begin
    remaining = budget
    for char in text[begin:]:
        width = len(char.encode('utf-8'))
        if width > remaining:
            break
        remaining -= width
        end += 1
    return start, offsets[end], text[begin:end], None if end == len(text) else offsets[end]


class RangeTests(unittest.TestCase):
    def test_exact_unicode_roundtrip(self):
        original = '\ufeffA\r\n中e\u0301😀\r\n' * 40
        for budget in (4, 5, 7, 16, 4096):
            at, pieces = 0, []
            while at is not None:
                start, end, body, nxt = page(original, at, budget)
                self.assertEqual(start, at)
                self.assertLessEqual(len(body.encode('utf-8')), budget)
                self.assertEqual(end-start, len(body.encode('utf-16-le')) // 2)
                if nxt is not None:
                    self.assertGreater(nxt, at)
                pieces.append(body)
                at = nxt
            self.assertEqual(''.join(pieces), original)
    def test_surrogate_boundary(self):
        self.assertEqual(page('a😀b', 1, 4), (1, 3, '😀', 3))
        with self.assertRaises(ValueError):
            page('a😀b', 2, 4)
    def test_exact_end(self):
        self.assertEqual(page('😀', 2, 4), (2, 2, '', None))
        self.assertEqual(page('', 0, 4), (0, 0, '', None))
    def test_no_hidden_normalization(self):
        self.assertEqual(page('e\u0301\r\n', 0, 4), (0, 3, 'e\u0301\r', 3))
        self.assertEqual(page('e\u0301\r\n', 3, 4), (3, 4, '\n', None))
    def test_bad_offset(self):
        for start in (-1, 3, 0.1, True):
            with self.assertRaises(ValueError):
                page('a', start, 4)
    def test_bad_budget(self):
        for budget in (0, 3, 4097, True, 4.5):
            with self.assertRaises(ValueError):
                page('a', 0, budget)
    def test_invalid_unicode(self):
        with self.assertRaises(UnicodeEncodeError):
            page('\ud800', 0, 4)
    def test_maximum_foundation_body(self):
        text = '😀' * (524288 // 4)
        self.assertEqual(page(text, 262140, 4096), (262140, 262144, '😀😀', None))


if __name__ == '__main__':
    unittest.main(verbosity=2)
