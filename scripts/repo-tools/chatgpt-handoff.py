#!/usr/bin/env python3
"""Offscreen scoped text handoff engine v1. Linux/WSL, Git, Python 3.9+, Node commit hook.
Self-contained deliveries embed a reviewed PAYLOAD below. No dynamic code or shell commands
from payload; no file removals/moves, binary edits, merge, checkout, reset or rebase.
"""
import argparse
import difflib
import fcntl
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess
import sys
import tempfile
import time

PAYLOAD = None  # PACK_PAYLOAD_V1


def configure(payload):
    global BASE, BRANCH, ORIGINS, ANCESTORS, ADDITIONS, EDITS, DEPS, OWNED, MESSAGE, STRICT, BASE_BLOBS
    require(isinstance(payload,dict),'missing embedded payload; use --pack PAYLOAD.json OUTPUT.py')
    require(set(payload)=={'version','base','branch','ancestors','additions','edits','dependencies','base_blobs','strict','message'},'invalid payload fields')
    require(payload['version']==1,'unsupported payload version')
    sha=lambda x:isinstance(x,str) and re.fullmatch(r'[0-9a-f]{40}',x) is not None
    BASE=payload['base'];BRANCH=payload['branch'];ANCESTORS=payload['ancestors']
    require(sha(BASE) and isinstance(ANCESTORS,list) and all(sha(x) for x in ANCESTORS),'invalid baseline/ancestry')
    require(isinstance(BRANCH,str) and re.fullmatch(r'(?:main|(?:implementation|change)/[a-z0-9][a-z0-9._-]*)',BRANCH) is not None,'unsupported branch')
    ORIGINS={'https://github.com/DenisSkulovic/offscreen-rpg','https://github.com/DenisSkulovic/offscreen-rpg.git','git@github.com:DenisSkulovic/offscreen-rpg.git','ssh://git@github.com/DenisSkulovic/offscreen-rpg.git'}
    ADDITIONS=payload['additions'];EDITS=payload['edits'];DEPS=payload['dependencies'];BASE_BLOBS=payload['base_blobs'];STRICT=payload['strict'];MESSAGE=payload['message']
    require(all(isinstance(x,dict) for x in (ADDITIONS,EDITS,DEPS,BASE_BLOBS)),'invalid payload maps')
    require(not(set(ADDITIONS)&set(EDITS)) and not((set(ADDITIONS)|set(EDITS))&set(DEPS)),'overlapping write/dependency scope')
    require(set(BASE_BLOBS)==set(EDITS) and all(sha(x) for x in list(BASE_BLOBS.values())+list(DEPS.values())),'missing/invalid inspected blob IDs')
    require(isinstance(STRICT,list) and set(STRICT)<=set(EDITS),'invalid strict edit list')
    OWNED=sorted(set(ADDITIONS)|set(EDITS))
    require(OWNED and len(OWNED)<=1000,'empty or excessive scope')
    for p in set(OWNED)|set(DEPS):
        require(isinstance(p,str) and re.fullmatch(r'[A-Za-z0-9_.@+()/ -]+',p) is not None and not p.startswith('-') and all(x not in ('','.','..','.git') for x in p.split('/')) and not PurePosixPath(p).is_absolute(),f'unsafe path: {p!r}')
    require(all(isinstance(x,str) and x.endswith('\n') for x in ADDITIONS.values()),'addition must be complete UTF-8 text with newline')
    for anchors in EDITS.values():
        require(isinstance(anchors,list) and anchors,'missing exact anchors')
        for pair in anchors:
            require(isinstance(pair,(list,tuple)) and len(pair)==2 and all(isinstance(x,str) and x for x in pair) and pair[0]!=pair[1],'invalid or empty anchor')
    require(isinstance(MESSAGE,str) and MESSAGE.strip()==MESSAGE and '\n\nWhy:' in MESSAGE and '\nEvidence:' in MESSAGE,'invalid authored message')
    # The external repository validator is an inspected, clean read dependency.
    require('scripts/repo-tools/check-commit-message.mjs' in DEPS,'missing commit policy validator dependency')


def pack(source,output):
    payload=json.loads(Path(source).read_text(encoding='utf-8'))
    configure(payload)
    original=Path(__file__).read_text(encoding='utf-8')
    marker='PAYLOAD = None  # PACK_PAYLOAD_V1\n'
    require(original.count(marker)==1,'not an unbundled engine')
    artifact=original.replace(marker,'PAYLOAD = '+repr(payload)+'  # PACK_PAYLOAD_V1\n',1)
    compile(artifact,str(output),'exec')
    with Path(output).open('x',encoding='utf-8') as f: f.write(artifact)
    print('Packed:',output)

def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def git(cwd, *args, data=None, allowed=(0,)):
    r = subprocess.run(['git', '--literal-pathspecs', '-C', str(cwd), *args], input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if r.returncode not in allowed:
        raise RuntimeError(f"git {' '.join(args)} failed ({r.returncode}): {r.stderr.decode(errors='replace').strip()}")
    return r.stdout


def line(cwd, *args):
    return git(cwd, *args).decode().strip()


def blob(data):
    return hashlib.sha1(b'blob '+str(len(data)).encode()+b'\0'+data).hexdigest()


def tree(cwd, rev, path):
    raw=git(cwd,'ls-tree','-z',rev,'--',path)
    if not raw:
        return None, None
    rows=raw.rstrip(b'\0').split(b'\0')
    require(len(rows)==1, f'ambiguous tree entry: {path}')
    meta,name=rows[0].split(b'\t',1)
    mode,kind,oid=meta.decode().split()
    require(name.decode()==path and (mode=='100644' or (path in DEPS and mode=='100755')) and kind=='blob', f'unexpected path type/mode: {path}')
    return oid, git(cwd,'cat-file','blob',oid)


def index(cwd,path):
    raw=git(cwd,'ls-files','--stage','-z','--',path)
    if not raw:
        return None
    rows=raw.rstrip(b'\0').split(b'\0')
    require(len(rows)==1,f'unmerged/ambiguous index: {path}')
    meta,name=rows[0].split(b'\t',1)
    mode,oid,stage=meta.decode().split()
    require(name.decode()==path and stage=='0' and (mode=='100644' or (path in DEPS and mode=='100755')),f'unexpected index path type: {path}')
    flag=git(cwd,'ls-files','-v','-z','--',path)
    require(flag.startswith(b'H '),f'skip-worktree/assume-unchanged or other index flag: {path}')
    return oid


def local_file(cwd,path):
    p=cwd/path
    for parent in p.parents:
        if parent==cwd: break
        require(not os.path.lexists(parent) or (parent.is_dir() and not parent.is_symlink()),f'unsafe parent: {parent}')
    if not os.path.lexists(p): return None
    mode=p.lstat().st_mode
    require(stat.S_ISREG(mode) and (path in DEPS or not (mode&0o111)),f'not a normal non-executable file: {path}')
    return p.read_bytes()


def target(start):
    require(not any(os.environ.get(k) for k in ('GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_COMMON_DIR','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES','GIT_NAMESPACE','GIT_CONFIG_COUNT','GIT_CONFIG_PARAMETERS','GIT_LITERAL_PATHSPECS','GIT_GLOB_PATHSPECS','GIT_NOGLOB_PATHSPECS','GIT_ICASE_PATHSPECS')), 'Git environment redirects custody; unset overrides')
    root=Path(line(start,'rev-parse','--show-toplevel')).resolve()
    common=Path(line(root,'rev-parse','--path-format=absolute','--git-common-dir')).resolve()
    for opts in (('--all',),('--push','--all')):
        urls=line(root,'remote','get-url',*opts,'origin').splitlines()
        require(len(urls)==1 and urls[0] in ORIGINS,f'unexpected origin: {urls}')
    rows=git(root,'worktree','list','--porcelain','-z').split(b'\0\0')
    matches=[]
    for record in rows:
        fields=record.strip(b'\0').split(b'\0')
        if b'branch refs/heads/'+BRANCH.encode() in fields:
            work=[v[9:] for v in fields if v.startswith(b'worktree ')]
            require(len(work)==1,f'ambiguous worktree record: {record!r}')
            matches.append(Path(os.fsdecode(work[0])).resolve())
    require(len(matches)==1,f'expected one attached {BRANCH} worktree; found {matches}')
    dest=matches[0]
    require(dest.is_dir() and Path(line(dest,'rev-parse','--show-toplevel')).resolve()==dest,'invalid target worktree')
    require(Path(line(dest,'rev-parse','--path-format=absolute','--git-common-dir')).resolve()==common,'target is different repository')
    require(line(dest,'symbolic-ref','--quiet','--short','HEAD')==BRANCH,'target branch changed')
    return dest,common


def check_target(cwd):
    head=line(cwd,'rev-parse','HEAD')
    require(line(cwd,'symbolic-ref','--quiet','--short','HEAD')==BRANCH,'target branch changed')
    git(cwd,'merge-base','--is-ancestor',BASE,head)
    for name in ('MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','rebase-merge','rebase-apply','sequencer'):
        require(not Path(line(cwd,'rev-parse','--path-format=absolute','--git-path',name)).exists(),f'in-progress Git operation: {name}')
    return head


def verify_dependencies(cwd,head):
    for ref in ANCESTORS:
        git(cwd,'merge-base','--is-ancestor',ref,head)
    for path,sha in DEPS.items():
        oid,data=tree(cwd,head,path)
        require(oid==sha,f'reviewed semantic dependency changed/missing: {path}; revalidate before applying')
        require(index(cwd,path)==oid and local_file(cwd,path)==data,f'dirty reviewed semantic dependency: {path}')


def apply_anchors(path,text,anchors):
    for old,new in anchors:
        if text.count(new)==1:
            # Detect a second standalone old anchor, even when new contains old.
            require(text.replace(new,'',1).count(old)==0,f'ambiguous duplicate anchor: {path}')
            continue
        require(text.count(new)==0 and text.count(old)==1,f'overlapping/missing/ambiguous anchor: {path}')
        text=text.replace(old,new,1)
    return text


def desired(path,before):
    if path in ADDITIONS:
        new=ADDITIONS[path].encode()
        require(before is None or before==new,f'conflicting existing addition: {path}')
        return new
    require(before is not None,f'inspected shared file removed: {path}')
    result = apply_anchors(path,before.decode(),EDITS[path]).encode()
    # Newline normalization is limited to the owned UTF-8 text being edited.
    if not result.endswith(b'\n'):
        result += b'\n'
    return result


def plan(cwd,head):
    verify_dependencies(cwd,head)
    result={}
    for path in OWNED:
        base_data=tree(cwd,BASE,path)[1]
        if path in ADDITIONS:
            require(base_data is None,f'new path already existed at inspected base: {path}')
        elif path in EDITS:
            require(base_data is not None,f'base missing: {path}')
            require(blob(base_data)==BASE_BLOBS[path],f'inspected base blob mismatch: {path}')
            for old,new in EDITS[path]:
                require(base_data.decode().count(old)==1,f'inspected base anchor mismatch: {path}')
        oid,before=tree(cwd,head,path)
        if path in STRICT:
            require(before in (base_data,desired(path,base_data)),f'governing document drift: {path}')
        want=desired(path,before)
        disk=local_file(cwd,path);ix=index(cwd,path)
        require(ix in (oid,blob(want)),f'unrelated staged change: {path}')
        require(disk==before or disk==want,f'dirty affected path with unverified content: {path}')
        require(ix!=blob(want) or disk==want,f'index/worktree diverge: {path}')
        result[path]=(before,disk,want)
    return result


def validate(cwd,changes):
    for path,(_,_,want) in changes.items():
        require(want.endswith(b'\n'),f'no final newline: {path}')
        require(b'\0' not in want,f'NUL in text: {path}')
        want.decode('utf-8',errors='strict')
        if path.endswith('.py'):
            compile(want,path,'exec')
    with tempfile.TemporaryDirectory(prefix='handoff-check-') as td:
        msg=Path(td)/'message.txt';msg.write_text(MESSAGE+'\n',encoding='utf-8')
        subprocess.run(['node',str(cwd/'scripts/repo-tools/check-commit-message.mjs'),str(msg)],cwd=cwd,check=True,timeout=30)
    print('PASS: scoped text/Python syntax and repository commit-message check. Behavioral and repository-wide checks are separate.')

def preview(changes):
    for path,(before,disk,want) in changes.items():
        if disk==want:
            print('ALREADY APPLIED',path)
            continue
        print('ADD' if before is None else 'EDIT',path)
        a=(disk or b'').decode().splitlines(); b=want.decode().splitlines()
        diff=list(difflib.unified_diff(a,b,fromfile='a/'+path,tofile='b/'+path,lineterm=''))
        print(f'  {sum(l.startswith("+") for l in diff[2:])} additions, {sum(l.startswith("-") for l in diff[2:])} deletions')


def write_file(cwd,path,want):
    p=cwd/path
    p.parent.mkdir(parents=True,exist_ok=True)
    local_file(cwd,path)
    with tempfile.NamedTemporaryFile(dir=p.parent,prefix='.handoff-',delete=False) as t:
        tmp=Path(t.name)
        t.write(want)
    try:
        os.chmod(tmp,0o644)
        os.replace(tmp,p)
    finally:
        if tmp.exists(): tmp.unlink()


def remote_head(cwd):
    rows=line(cwd,'ls-remote','--heads','origin','refs/heads/'+BRANCH).splitlines()
    require(len(rows)==1,'missing/ambiguous remote target branch')
    oid,ref=rows[0].split()
    require(ref=='refs/heads/'+BRANCH,'unexpected remote ref')
    return oid


def check_commit(cwd,head,parent,expected):
    require(line(cwd,'rev-parse',head+'^')==parent,'commit parent mismatch')
    require(line(cwd,'show','-s','--format=%B',head)==MESSAGE,'commit message mismatch')
    paths=git(cwd,'diff-tree','--no-commit-id','--name-only','-r','-z',parent,head).rstrip(b'\0').split(b'\0')
    require(set(p.decode() for p in paths if p)==set(expected),'unexpected paths in commit; not pushing')
    for path,want in expected.items():
        require(tree(cwd,head,path)[1]==want,f'committed bytes differ: {path}; not pushing')


def run(cwd,mode):
    head=check_target(cwd)
    changes=plan(cwd,head)
    print('Target:',BRANCH,head,'\nCheckout:',cwd,flush=True)
    print('Scope:',len(OWNED),'explicit paths; unrelated files excluded.')
    preview(changes)
    validate(cwd,changes)
    require(check_target(cwd)==head,'HEAD changed during validation')
    require(plan(cwd,head)==changes,'worktree/index changed during validation')
    if mode=='apply':
        for path,(_,disk,want) in changes.items():
            require(local_file(cwd,path)==disk,f'worktree changed before write: {path}')
            if disk!=want:
                write_file(cwd,path,want)
                print('APPLIED',path)
        git(cwd,'diff','--check','HEAD','--',*OWNED)
        print(git(cwd,'diff','--stat','HEAD','--',*OWNED).decode(),end='')
        print(git(cwd,'status','--short','--',*OWNED).decode(),end='')
        print(f'{len(changes)} scoped text paths.')
        print('Application complete; no commit or push.')
        return
    require(all(disk==want for _,disk,want in changes.values()),'apply first; expected result not present')
    pending={p:want for p,(before,_,want) in changes.items() if before!=want}
    remote=remote_head(cwd)
    if not pending:
        if remote==head:
            print('Already committed and published:',head);return
        # Permit retry only of the exact one-commit helper publication, never a batch of unrelated local commits.
        previous={p:tree(cwd,head,p)[1] for p in OWNED if tree(cwd,head+'^',p)[1]!=tree(cwd,head,p)[1]}
        require(previous,'local tip does not contain this handoff; refusing push')
        check_commit(cwd,head,remote,previous)
        for p,want in previous.items():
            base_data=tree(cwd,head+'^',p)[1]
            require(desired(p,base_data)==want,f'prior commit not exact handoff: {p}')
        new=head
    else:
        require(remote==head,'remote target differs from local HEAD; preserve work, no automatic merge/rebase')
        require(check_target(cwd)==head and plan(cwd,head)==changes,'target changed before publication')
        git(cwd,'add','--',*pending)
        git(cwd,'diff','--cached','--check','--',*pending)
        # --only excludes all unrelated staged changes; normal hooks remain enabled.
        print(git(cwd,'commit','--only','-m',MESSAGE,'--',*pending).decode(),end='')
        new=line(cwd,'rev-parse','HEAD')
        check_commit(cwd,new,head,pending)
    require(check_target(cwd)==new,'target changed before push')
    print(git(cwd,'push','origin',new+':refs/heads/'+BRANCH).decode(),end='')
    require(remote_head(cwd)==new,'remote tip changed after push; inspect before continuing')
    print('Published:',new)


def main():
    configure(PAYLOAD)
    parser=argparse.ArgumentParser(description=__doc__)
    group=parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--apply',action='store_true');group.add_argument('--publish',action='store_true')
    parser.add_argument('commands',nargs=argparse.REMAINDER)
    args=parser.parse_args()
    if args.publish:
        cmds=args.commands[1:] if args.commands[:1]==['--'] else args.commands
        require(cmds==['git','commit','-m',MESSAGE,'--then','git','push','origin','HEAD:refs/heads/'+BRANCH], 'publication command/message must match the authored plan exactly')
    else:
        require(not args.commands,'unexpected application arguments')
    cwd,common=target(Path.cwd())
    lockdir=common/'offscreen-joins'
    lockdir.mkdir(exist_ok=True)
    require(lockdir.is_dir() and not lockdir.is_symlink(),'unsafe join-lock directory')
    lock=lockdir/(re.sub(r'[^A-Za-z0-9._-]','_',BRANCH)+'.lock')
    fd=os.open(lock,os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    try:
        require(stat.S_ISREG(os.fstat(fd).st_mode),'unsafe join lock')
        end=time.monotonic()+60
        while True:
            try: fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB);break
            except BlockingIOError:
                require(time.monotonic()<end,'join lock busy; no changes made')
                time.sleep(.2)
        require(target(Path.cwd())==(cwd,common),'target changed while acquiring lock')
        run(cwd,'apply' if args.apply else 'publish')
    finally:
        os.close(fd)


if __name__ == '__main__':
    try:
        if len(sys.argv)==4 and sys.argv[1]=='--pack':
            pack(sys.argv[2],sys.argv[3])
        else:
            main()
    except (RuntimeError, ValueError, OSError, subprocess.SubprocessError) as e:
        print('STOP:',e,file=sys.stderr);sys.exit(1)
