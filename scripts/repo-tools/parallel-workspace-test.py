#!/usr/bin/env python3
"""Focused provider-free tests for scoped handoffs and session reads.
Temporary Git repos only. The fixture engine permits its own bare origin in lieu
of the real GitHub URL and uses a small fixture commit validator.
"""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

HERE=Path(__file__).resolve().parent
PY=sys.executable
MSG='docs(repo): record scoped fixture update\n\nWhy: Test independent writers.\nEvidence: Fixture check.'
ENTRY='work/sessions/entries/2026-12-01/d04--episode--'+'a'*32+'.md'
OTHER='work/sessions/entries/2026-12-01/d06--episode--'+'b'*32+'.md'
DEP='scripts/repo-tools/check-commit-message.mjs'


def command(cwd,*args,ok=True):
    p=subprocess.run(args,cwd=cwd,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=30)
    if ok and p.returncode:
        raise AssertionError(f'{args}: {p.returncode}\n{p.stdout}')
    if not ok and not p.returncode:
        raise AssertionError(f'expected refusal: {args}\n{p.stdout}')
    return p.stdout


class Workspace(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(prefix='offscreen-workspace-test-')
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        self.repo=self.root/'repo';self.repo.mkdir()
        self.origin=self.root/'remote.git'
        self.g('init','-b','main');self.g('config','user.name','Fixture');self.g('config','user.email','fixture@example.invalid')
        command(self.root,'git','init','--bare',str(self.origin))
        self.g('remote','add','origin',str(self.origin))
        self.put('catalog.md','Header\n\nD04 old') # intentionally missing newline
        self.put('governance.md','Original rule\n')
        self.put('work/sessions/2026-12-01.md','# Legacy day\nOriginal note\n')
        self.put('other.md','Original\n')
        self.put(DEP,"import {readFileSync} from 'node:fs'; if (!readFileSync(process.argv[2],'utf8').includes('Evidence:')) process.exit(1);\n")
        self.g('add','--','catalog.md','governance.md','work/sessions/2026-12-01.md','other.md',DEP)
        self.g('commit','-m','fixture baseline');self.g('push','origin','HEAD:refs/heads/main')
        self.base=self.g('rev-parse','HEAD').strip()
        # Only the fixture copy is allowed to point to a synthetic bare remote.
        text=(HERE/'chatgpt-handoff.py').read_text(encoding='utf-8')
        line=next(l for l in text.splitlines() if l.startswith('    ORIGINS='))
        self.engine=self.root/'engine.py';self.engine.write_text(text.replace(line,'    ORIGINS={'+repr(str(self.origin))+'}',1),encoding='utf-8')
        self.payload={'version':1,'base':self.base,'branch':'main','ancestors':[], 'additions':{ENTRY:'# D04\nOne episode\n'},'edits':{'catalog.md':[['D04 old','D04 new']]},'base_blobs':{'catalog.md':self.oid('catalog.md')},'strict':[],'dependencies':{DEP:self.oid(DEP)},'message':MSG}

    def g(self,*args,ok=True): return command(self.repo,'git',*args,ok=ok)
    def put(self,path,text):
        p=self.repo/path;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(text,encoding='utf-8')
    def oid(self,path): return self.g('rev-parse',self.base+':'+path).strip()
    def pack(self,name='delivered',payload=None):
        p=self.root/(name+'.json');p.write_text(json.dumps(payload or self.payload),encoding='utf-8')
        out=self.root/(name+'.py');command(self.repo,PY,str(self.engine),'--pack',str(p),str(out));return out
    def apply(self,helper,cwd=None,ok=True):return command(cwd or self.repo,PY,str(helper),'--apply',ok=ok)
    def publish(self,helper,cwd=None,ok=True):return command(cwd or self.repo,PY,str(helper),'--publish','--','git','commit','-m',MSG,'--then','git','push','origin','HEAD:refs/heads/main',ok=ok)
    def notes(self,*args,ok=True):return command(self.repo,PY,str(HERE/'session-notes.py'),*args,ok=ok)
    def commit(self,path,msg):self.g('add','--',path);self.g('commit','--only','-m',msg,'--',path);self.g('push','origin','HEAD:refs/heads/main')

    def test_two_commands_idempotent_dirty_notes_and_unrelated_index(self):
        helper=self.pack();self.put('work/sessions/2026-12-01.md','Uncommitted foreign notes\n');self.put('other.md','Staged foreign edit\n');self.g('add','--','other.md')
        self.apply(helper);self.assertEqual(self.g('rev-parse','HEAD').strip(),self.base)
        self.assertEqual((self.repo/'catalog.md').read_bytes(),b'Header\n\nD04 new\n');self.apply(helper)
        self.publish(helper);tip=self.g('rev-parse','HEAD').strip();self.assertNotEqual(tip,self.base)
        self.assertEqual(set(self.g('diff-tree','--no-commit-id','--name-only','-r',tip).splitlines()),{'catalog.md',ENTRY})
        self.assertEqual(self.g('diff','--cached','--name-only').strip(),'other.md')
        self.assertEqual((self.repo/'work/sessions/2026-12-01.md').read_text(),'Uncommitted foreign notes\n')
        self.publish(helper);self.assertEqual(self.g('rev-parse','HEAD').strip(),tip)

    def test_nonoverlapping_descendant_and_independent_entries(self):
        helper=self.pack();self.put('catalog.md','D06 progress\nHeader\n\nD04 old');self.commit('catalog.md','foreign progress')
        self.put(OTHER,'# D06\nOther episode\n');self.commit(OTHER,'foreign episode')
        self.apply(helper);self.publish(helper)
        self.assertEqual((self.repo/'catalog.md').read_text(),'D06 progress\nHeader\n\nD04 new\n')
        notes=self.notes('read','--date','2026-12-01');self.assertIn('Original note',notes);self.assertIn('One episode',notes);self.assertIn('Other episode',notes)
        self.assertNotIn('Other episode',self.notes('read','--scope','d04'))
        self.assertNotIn('One episode',self.notes('read','--ref',self.base))
        self.assertIn(OTHER,self.notes('list'))

    def test_overlap_refuses_before_writing(self):
        helper=self.pack();self.put('catalog.md','Header\nD04 different\n');self.commit('catalog.md','crossed edit')
        self.assertIn('anchor',self.apply(helper,ok=False));self.assertFalse((self.repo/ENTRY).exists())

    def test_same_id_different_bytes_refuses(self):
        helper=self.pack();self.put(ENTRY,'# Contradictory entry\n');self.commit(ENTRY,'crossed identity')
        self.assertIn('conflicting existing addition',self.apply(helper,ok=False));self.assertIn('D04 old',(self.repo/'catalog.md').read_text())

    def test_dirty_owned_refuses(self):
        helper=self.pack();self.put('catalog.md','Foreign dirty edit\n')
        self.assertIn('dirty affected path',self.apply(helper,ok=False));self.assertFalse((self.repo/ENTRY).exists())

    def test_strict_governing_drift_refuses(self):
        self.payload['edits']['governance.md']=[['Original rule','Changed rule']];self.payload['base_blobs']['governance.md']=self.oid('governance.md');self.payload['strict']=['governance.md']
        helper=self.pack();self.put('governance.md','Original rule\nIndependent new rule\n');self.commit('governance.md','policy drift')
        self.assertIn('governing document drift',self.apply(helper,ok=False));self.assertFalse((self.repo/ENTRY).exists())

    def test_dependency_drift_refuses(self):
        helper=self.pack();self.put(DEP,'// changed validator\n');self.commit(DEP,'dependency changed')
        self.assertIn('semantic dependency',self.apply(helper,ok=False));self.assertFalse((self.repo/ENTRY).exists())

    def test_wrong_publication_and_missing_apply_refuse(self):
        helper=self.pack();self.assertIn('apply first',self.publish(helper,ok=False))
        command(self.repo,PY,str(helper),'--publish','--','git','commit','-m','wrong','--then','git','push','origin','HEAD:refs/heads/main',ok=False)
        self.assertEqual(self.g('rev-parse','HEAD').strip(),self.base)

    def test_worktree_discovery_from_other_checkout(self):
        helper=self.pack();other=self.root/'other-worktree';self.g('worktree','add','-b','change/fixture',str(other),'main')
        self.apply(helper,cwd=other);self.assertFalse((other/ENTRY).exists());self.publish(helper,cwd=other)
        self.assertEqual(command(other,'git','branch','--show-current').strip(),'change/fixture')

    def test_reader_ignores_dirty_and_refuses_duplicate_id(self):
        self.put(ENTRY,'# Uncommitted note\n');self.assertNotIn('Uncommitted note',self.notes('read'))
        self.commit(ENTRY,'first entry');dupe=OTHER.replace('b'*32,'a'*32);self.put(dupe,'# Duplicate\n');self.commit(dupe,'duplicate identity')
        self.assertIn('duplicate session entry identity',self.notes('read',ok=False))

    def test_reader_refuses_symlink(self):
        path=self.repo/ENTRY;path.parent.mkdir(parents=True);path.symlink_to('../../../../other.md');self.commit(ENTRY,'symlink fixture')
        self.assertIn('invalid session entry mode',self.notes('list',ok=False))

    def test_origin_guard(self):
        helper=self.pack();self.g('remote','set-url','origin',str(self.root/'foreign.git'))
        self.assertIn('unexpected origin',self.apply(helper,ok=False));self.assertFalse((self.repo/ENTRY).exists())


if __name__=='__main__':unittest.main(verbosity=2)
