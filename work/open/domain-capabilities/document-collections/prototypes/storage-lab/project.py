"""STOR-INV-1 fleet projection. Run inside a results directory.

Measured: results.jsonl (in-process payload), git-results.jsonl (native Git packs), pg-results.jsonl (native
PostgreSQL 18.7: heap + TOAST + indexes; `constructed` includes migration 0003's per-body search projection).
Assumed (labelled): story profiles, current corpus sizes, fleet mix. Prices are not projected here.

Comparison rule (like with like): every option gets
  history bytes (measured ratio per class x assumed revisions)
  + one identical CURRENT term (current text kept full for current reads + current-only search index),
except A-constructed, whose measured total already contains its own bodies and per-body search projection.
"""
import json

L = lambda f: [json.loads(x) for x in open(f)]
CLS = {'h2': 'passage', 'h1': 'notes', 'h7': 'fork', 'h6': 'append', 'h5': 'rewrite', 'h3': 'large', 'h4': 'max8'}
cls = lambda h: CLS[h[:2]]

ratio, log_per_rev = {}, {}
for r in L('results.jsonl'):
    if r.get('stoppedAt'):
        continue
    ratio[(r['strategy'], cls(r['history']))] = r['logicalBytes'] / r['physicalBytes']
    log_per_rev[cls(r['history'])] = r['logicalBytes'] / r['revisions']
for r in L('git-results.jsonl'):
    ratio[('git-aggressive', cls(r['history']))] = r['logicalBytes'] / r['repackAggressiveBytes']
idx_per_byte = []
for r in L('pg-results.jsonl'):
    c = cls(r['history'])
    ratio[('pg-' + r['variant'], c)] = r['logicalBytes'] / r['totalBytes']
    ratio[('wal-' + r['variant'], c)] = r['walBytes'] / r['logicalBytes']
    if r['variant'] == 'constructed':
        s = r['sizes']['document_search_chunk']
        idx = s['heap'] + s['toast'] + s['indexes'] + r['indexes']['document_body_text_trgm_idx']
        idx_per_byte.append(idx / r['logicalBytes'])
IDX = max(idx_per_byte)  # conservative: highest measured search bytes per indexed text byte
CUR_TEXT = 1 / min(ratio[('pg-lz4-plain', c)] for c in CLS.values() if ('pg-lz4-plain', c) in ratio)

PROFILES = {  # assumed retained revisions per class over a story's life (OD-W6-4 retains all)
    'small':    {'passage': 1_500,  'notes': 2_000,   'append': 0,     'rewrite': 100,   'large': 0,     'max8': 0},
    'ordinary': {'passage': 5_000,  'notes': 30_000,  'append': 2_000, 'rewrite': 1_000, 'large': 0,     'max8': 0},
    'heavy':    {'passage': 25_000, 'notes': 200_000, 'append': 5_000, 'rewrite': 5_000, 'large': 600,   'max8': 0},
    'worst':    {'passage': 25_000, 'notes': 200_000, 'append': 5_000, 'rewrite': 5_000, 'large': 3_000, 'max8': 400},
}
CURRENT = {  # assumed current corpus bytes per story
    'small': 300 * 6e3 + 20 * 150e3,
    'ordinary': 1_000 * 6e3 + 60 * 150e3 + 2 * 600e3,
    'heavy': 5_000 * 6e3 + 200 * 150e3 + 5 * 600e3 + 2 * 2.6e6,
    'worst': 5_000 * 6e3 + 200 * 150e3 + 5 * 600e3 + 10 * 2.6e6 + 2 * 8e6,
}
MIX = {'small': 0.60, 'ordinary': 0.30, 'heavy': 0.09, 'worst': 0.01}
STRATS = [
    ('A  constructed (bodies + per-body search, measured)', 'pg-constructed', False),
    ("A' lz4 full bodies + current-only search", 'pg-lz4-plain', True),
    ('B  Text Versioning v2, caps lifted', 'tv-lifted', True),
    ('C  Git aggressive pack', 'git-aggressive', True),
    ('D  anchored zstd single hop', 'anchor-zstd', True),
    ('D  chained zstd, proposed policy (PostgreSQL)', 'pg-chain-bytea', True),
    ('E  segments 16 MiB + hot tail', 'segment-zstd-16m', True),
]

def history(profile, strat):
    logical = phys = 0
    for c, n in PROFILES[profile].items():
        if not n:
            continue
        lb = n * log_per_rev[c]
        logical += lb
        r = ratio.get((strat, c))
        if r is None:
            return logical, None
        phys += lb / r
    return logical, phys

current = lambda p: CURRENT[p] * (CUR_TEXT + IDX)
GB, TB = 1e9, 1e12
print(f'Current term per byte of current corpus: text {CUR_TEXT:.2f} + search index {IDX:.2f} (measured)\n')
print(f"{'option':52} " + ' '.join(f'{p:>10}' for p in PROFILES) + '   (GB per story: history | +current)')
for name, s, add in STRATS:
    cells = []
    for p in PROFILES:
        _, h = history(p, s)
        cells.append('n/a' if h is None else f'{h / GB:.3f}|{(h + (current(p) if add else 0)) / GB:.2f}')
    print(f'{name:52} ' + ' '.join(f'{c:>10}' for c in cells))
print('\nlogical history per story (GB):', {p: round(history(p, 'pg-lz4-plain')[0] / GB, 2) for p in PROFILES})
print('\nFleet totals (TB), mix', MIX)
for fleet in (100, 1_000, 10_000):
    row = []
    for name, s, add in STRATS:
        tot = 0
        for p, share in MIX.items():
            _, h = history(p, s)
            if h is None:
                tot = None
                break
            tot += fleet * share * (h + (current(p) if add else 0))
        row.append(f"{s}={'n/a' if tot is None else f'{tot / TB:.3f}'}")
    print(f'{fleet:6}: ' + '  '.join(row))
print('\nWAL / logical:', {c: (round(ratio.get(('wal-constructed', c), 0), 2), round(ratio.get(('wal-chain-bytea', c), 0), 3)) for c in CLS.values()})
