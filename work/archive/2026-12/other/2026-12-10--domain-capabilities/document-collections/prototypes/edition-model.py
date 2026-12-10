"""LIB-D01 design-only differential specimen; not SQL or runtime source."""
from random import Random


def project(rows, edition):
    out = {}
    for doc, start, end, value in rows:
        if start <= edition and (end is None or edition < end):
            assert doc not in out, 'overlapping document intervals'
            out[doc] = value
    assert len({v[0] for v in out.values()}) == len(out), 'overlapping paths'
    return out


def advance(rows, edition, changes):
    before = project(rows, edition - 1)
    after = before.copy()
    for doc, value in changes.items():
        if value is None:
            del after[doc]
        else:
            after[doc] = value
    if len({v[0] for v in after.values()}) != len(after):
        raise ValueError('conflicting path')
    # Model the single writer: close all touched open intervals, then insert.
    result = [(doc, start, edition if end is None and doc in changes else end, value)
              for doc, start, end, value in rows]
    result.extend((doc, edition, None, value) for doc, value in changes.items()
                  if value is not None)
    return result


def main():
    histories = 24
    editions = 150
    checked = 0
    for seed in range(histories):
        rng = Random(seed)
        rows, snapshots, next_id = [], [{}], 0
        for edition in range(1, editions + 1):
            before = snapshots[-1]
            changes = {}
            docs = list(before)
            if len(docs) >= 2 and rng.randrange(3) == 0:
                a, b = rng.sample(docs, 2)
                changes[a] = (before[b][0], before[a][1], before[a][2])
                changes[b] = (before[a][0], before[b][1], before[b][2])
            elif docs and rng.randrange(3) == 0:
                d = rng.choice(docs)
                changes[d] = None
            elif docs and rng.randrange(2) == 0:
                d = rng.choice(docs)
                changes[d] = (before[d][0], edition, rng.choice(('owner', 'restricted')))
            else:
                changes[next_id] = (f'path-{next_id}', edition, 'owner')
                next_id += 1
            expected = before.copy()
            for d, v in changes.items():
                if v is None:
                    del expected[d]
                else:
                    expected[d] = v
            rows = advance(rows, edition, changes)
            snapshots.append(expected)
            # Verify new edition plus three old editions per mutation.
            for pin in [edition, 0, rng.randrange(edition + 1), rng.randrange(edition + 1)]:
                assert project(rows, pin) == snapshots[pin]
                checked += 1
        for pin, expected in enumerate(snapshots):
            assert project(rows, pin) == expected
            checked += 1
    # Discriminators: path swap, invalid final set, historical policy restriction.
    rows = advance([], 1, {1: ('a', 1, 'owner'), 2: ('b', 1, 'owner')})
    try:
        advance(rows, 2, {1: ('b', 2, 'owner')})
    except ValueError:
        pass
    else:
        raise AssertionError('duplicate active path accepted')
    rows = advance(rows, 2, {1: ('b', 1, 'owner'), 2: ('a', 1, 'restricted')})
    assert project(rows, 1)[2] == ('b', 1, 'owner')
    assert project(rows, 2)[2] == ('a', 1, 'restricted')
    current_class = {doc: value[2] for doc, value in project(rows, 2).items()}
    visible = {d: v for d, v in project(rows, 1).items()
               if v[2] == 'owner' and current_class[d] == 'owner'}
    assert set(visible) == {1}, 'old pin bypassed current class'
    print(f'PASS: {histories} histories x {editions} publications; {checked} snapshot comparisons; swap, duplicate path and current-class restriction')


if __name__ == '__main__':
    main()
