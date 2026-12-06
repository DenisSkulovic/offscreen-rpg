"""STOR-INV-1 fleet projection from measured per-history ratios. Assumptions are explicit below.

Measured inputs: results.jsonl / results2.jsonl (in-process payload bytes), git-results.jsonl (native Git
pack bytes), pg-results.jsonl + pg-chain2.jsonl (native PostgreSQL 18.7 total relation bytes incl. TOAST,
indexes; constructed variant includes the search projection exactly as migration 0003 defines it).
"""
import json, sys
L = lambda f: [json.loads(x) for x in open(f)]
CLS = {'h2': 'passage', 'h1': 'notes', 'h7': 'fork', 'h6': 'append', 'h5': 'rewrite', 'h3': 'large', 'h4': 'max8'}
cls = lambda h: CLS[h[:2]]

ratio = {}  # (strategy, class) -> logical/physical
log_per_rev = {}
for r in L('results.jsonl') + L('results2.jsonl'):
    if r.get('stoppedAt'):
        continue
    ratio[(r['strategy'], cls(r['history']))] = r['logicalBytes'] / r['physicalBytes']
    log_per_rev[cls(r['history'])] = r['logicalBytes'] / r['revisions']
for r in L('git-results.jsonl'):
    ratio[('git-aggressive', cls(r['history']))] = r['logicalBytes'] / r['repackAggressiveBytes']
    ratio[('git-default', cls(r['history']))] = r['logicalBytes'] / r['repackDefaultBytes']
pg = L('pg-results.jsonl')
try:
    chain2 = {cls(r['history']): r for r in L('pg-chain2.jsonl')}
except FileNotFoundError:
    chain2 = {}
for r in pg:
    c = cls(r['history'])
    if r['variant'] == 'chain-bytea' and c in chain2:
        r = chain2[c]
    ratio[('pg-' + r['variant'], c)] = r['logicalBytes'] / r['totalBytes']
    ratio[('pg-wal-' + r['variant'], c)] = r['logicalBytes'] / r['walBytes']
for c, r in chain2.items():
    ratio[('pg-chain-bytea', c)] = r['logicalBytes'] / r['totalBytes']
    ratio[('pg-wal-chain-bytea', c)] = r['logicalBytes'] / r['walBytes']

# Search projection cost per logical byte of indexed text (constructed variant: chunk table + both GIN, per body).
idx_per_byte = {}
for r in pg:
    if r['variant'] != 'constructed':
        continue
    s = r['sizes']
    idx = s['document_search_chunk']['heap'] + s['document_search_chunk']['toast'] + s['document_search_chunk']['indexes'] + r['indexes']['document_body_text_trgm_idx']
    idx_per_byte[cls(r['history'])] = idx / r['logicalBytes']

# ---- Assumed story profiles: retained revisions per class over the story's life (all revisions kept, OD-W6-4).
# Current documents (for a current-only search index) = documents x final size, estimated from the traces.
PROFILES = {
    'small':    {'passage': 1_500,  'notes': 2_000,   'append': 0,     'rewrite': 100,   'large': 0,     'max8': 0},
    'ordinary': {'passage': 5_000,  'notes': 30_000,  'append': 2_000, 'rewrite': 1_000, 'large': 0,     'max8': 0},
    'heavy':    {'passage': 25_000, 'notes': 200_000, 'append': 5_000, 'rewrite': 5_000, 'large': 600,   'max8': 0},
    'worst':    {'passage': 25_000, 'notes': 200_000, 'append': 5_000, 'rewrite': 5_000, 'large': 3_000, 'max8': 400},
}
CURRENT = {  # current corpus bytes (documents x typical current size), assumption
    'small': 300 * 6e3 + 20 * 150e3, 'ordinary': 1_000 * 6e3 + 60 * 150e3 + 2 * 600e3,
    'heavy': 5_000 * 6e3 + 200 * 150e3 + 5 * 600e3 + 2 * 2.6e6, 'worst': 5_000 * 6e3 + 200 * 150e3 + 5 * 600e3 + 10 * 2.6e6 + 2 * 8e6,
}
STRATS = [
    ('A constructed (bodies+per-body search)', 'pg-constructed'),
    ('A body only, lz4 (story_play_content shape)', 'pg-lz4-plain'),
    ('B Text Versioning v2, caps lifted (payload)', 'tv-lifted'),
    ('C Git aggressive pack', 'git-aggressive'),
    ('D anchored zstd (payload)', 'anchor-zstd'),
    ('D chained zstd <=32 in PostgreSQL', 'pg-chain-bytea'),
    ('E segments 16 MiB + hot tail (payload)', 'segment-zstd-16m'),
]
GB = 1e9

def story_bytes(profile, strat):
    total = logical = 0
    for c, n in PROFILES[profile].items():
        if not n:
            continue
        lb = n * log_per_rev[c]
        logical += lb
        r = ratio.get((strat, c))
        if r is None:
            return logical, None
        total += lb / r
    return logical, total

print('Per-story retained history (GB): logical | physical per strategy')
for p in PROFILES:
    logical, _ = story_bytes(p, 'pg-lz4-plain')
    row = [f'{p:9} logical {logical / GB:7.2f}']
    for name, s in STRATS:
        _, t = story_bytes(p, s)
        row.append(f'{s}={t / GB:.3f}' if t else f'{s}=n/a')
    print('  '.join(row))

cur_idx = {p: CURRENT[p] * idx_per_byte.get('notes', 1.6) for p in PROFILES}
print('\nCurrent-only search projection per story (GB, constructed index cost per byte x current corpus):',
      {p: round(v / GB, 4) for p, v in cur_idx.items()})

MIX = {'small': 0.60, 'ordinary': 0.30, 'heavy': 0.09, 'worst': 0.01}
print('\nFleet (TB), mix', MIX)
for fleet in (100, 1_000, 10_000):
    row = [f'{fleet:6} stories']
    for name, s in STRATS:
        tot = 0
        ok = True
        for p, share in MIX.items():
            _, t = story_bytes(p, s)
            if t is None:
                ok = False
                break
            tot += fleet * share * t
        if s == 'pg-chain-bytea':
            tot += sum(fleet * share * cur_idx[p] for p, share in MIX.items())  # plus current-only search
        row.append(f'{s}={tot / 1e12:.3f}' if ok else f'{s}=n/a')
    print('  '.join(row))
print('\n(pg-chain-bytea fleet rows include a current-only search projection; constructed includes its per-body projection.)')
print('\nratios used:')
for c in ['passage', 'notes', 'fork', 'append', 'rewrite', 'large', 'max8']:
    print(f'  {c:8}', {s: round(ratio[(s, c)], 1) for _, s in STRATS if (s, c) in ratio},
          'wal(constructed)=', round(1 / ratio[('pg-wal-constructed', c)], 2) if ('pg-wal-constructed', c) in ratio else None,
          'wal(chain)=', round(1 / ratio[('pg-wal-chain-bytea', c)], 3) if ('pg-wal-chain-bytea', c) in ratio else None)
