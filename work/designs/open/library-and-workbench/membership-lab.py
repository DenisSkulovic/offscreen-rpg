#!/usr/bin/env python3
"""Offline logical contrast, not PostgreSQL, storage byte or latency proof."""
import random
import sqlite3


def scenario(initial, turns=1000, replacements=3):
    rng = random.Random(20261130)
    # Each append adds one new passage; replacements select existing stable slots.
    # Binary tree counts distinct nodes copied in a fixed 16-bit slot tree, including leaf.
    # This is a deliberately simple structural-sharing proxy, NOT a production B+ tree.
    snapshots = initial
    versions = initial
    nodes = 0
    for turn in range(1, turns + 1):
        size = initial + turn - 1
        slots = rng.sample(range(size), replacements) + [size]
        snapshots += size + 1
        versions += len(slots)
        nodes += len({(depth, slot >> (16 - depth)) for slot in slots for depth in range(17)})
    return initial, initial + turns, snapshots, versions, nodes


def logical_sql():
    db = sqlite3.connect(':memory:')
    db.executescript('''
      PRAGMA foreign_keys=ON;
      CREATE TABLE root(lib TEXT, seq INTEGER, id TEXT UNIQUE, PRIMARY KEY(lib,seq));
      CREATE TABLE slot(lib TEXT, path TEXT, doc TEXT, born INTEGER,
        PRIMARY KEY(lib,path), UNIQUE(lib,doc), FOREIGN KEY(lib,born) REFERENCES root(lib,seq));
      CREATE TABLE version(lib TEXT, path TEXT, seq INTEGER, rev TEXT, visible INTEGER, title TEXT,
        PRIMARY KEY(lib,path,seq), FOREIGN KEY(lib,path) REFERENCES slot(lib,path),
        FOREIGN KEY(lib,seq) REFERENCES root(lib,seq));
      CREATE INDEX version_lookup ON version(lib,path,seq DESC);
      INSERT INTO root VALUES ('world',0,'W0'),('story',0,'S0'),('other',0,'O0');
      INSERT INTO slot VALUES ('world','Characters/Innkeeper.md','Wdoc',0),
        ('story','Characters/Innkeeper.md','Sdoc',0),('other','Characters/Innkeeper.md','Odoc',0);
      INSERT INTO version VALUES ('world','Characters/Innkeeper.md',0,'Wrev0',1,'World innkeeper'),
        ('story','Characters/Innkeeper.md',0,'Srev0',1,'Old innkeeper'),
        ('other','Characters/Innkeeper.md',0,'Orev0',1,'Other innkeeper');
      INSERT INTO root VALUES ('story',1,'S1'),('world',1,'W1');
      INSERT INTO version VALUES ('story','Characters/Innkeeper.md',1,'Srev1',0,'Private new title'),
        ('world','Characters/Innkeeper.md',1,'Wrev1',1,'Revised world innkeeper');
    ''')
    query = '''SELECT s.path,v.rev,v.title FROM root r JOIN slot s ON s.lib=r.lib AND s.born<=r.seq
      JOIN version v ON v.lib=s.lib AND v.path=s.path AND v.seq=(SELECT max(x.seq) FROM version x
        WHERE x.lib=s.lib AND x.path=s.path AND x.seq<=r.seq)
      WHERE r.lib=? AND r.id=? AND v.visible=1 AND v.title LIKE ? ORDER BY s.path'''
    def read(lib, root, q='%'):
        return db.execute(query,(lib,root,q)).fetchall()
    assert read('story','S0')[0][1]=='Srev0'
    assert read('story','S1')==[]  # no fallback to earlier visible revision
    assert read('story','S1','%Old%')==[]
    assert read('world','W0')[0][1]=='Wrev0' and read('world','W1')[0][1]=='Wrev1'
    assert read('story','O0')==[] and read('world','S0')==[]
    # A prepared root and member are not published if the encompassing transaction fails.
    db.commit()
    try:
        with db:
            db.execute("INSERT INTO root VALUES ('story',2,'S2')")
            db.execute("INSERT INTO slot VALUES ('story','Scenes/2.md','P2',2)")
            db.execute("INSERT INTO version VALUES ('story','Scenes/2.md',2,'P2rev',1,'Scene two')")
            raise RuntimeError('simulated later scene insertion failure')
    except RuntimeError:
        pass
    assert db.execute("SELECT count(*) FROM root WHERE id='S2'").fetchone()[0]==0
    assert db.execute("SELECT count(*) FROM slot WHERE doc='P2'").fetchone()[0]==0
    assert read('story','S0')[0][1]=='Srev0'
    print('PASS logical SQL: historical roots, visibility-after-selection, scope, rollback')


if __name__ == '__main__':
    print('initial final full_snapshot_entries append_version_rows binary_nodes_after_genesis')
    for initial in (256, 2000, 8192):
        print(*scenario(initial))
    logical_sql()
