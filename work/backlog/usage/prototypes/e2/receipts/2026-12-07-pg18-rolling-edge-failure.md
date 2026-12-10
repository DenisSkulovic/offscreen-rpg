# USG E2 08B | failure diagnostics

Reported single run, 45 s, exit 1, cgroup OOM in fixture setup; no retry. Exact returned diagnostic blocks, individually hash verified.

## Console log

SHA-256 `b0fcb9abe4a18fa12d2c98b099f203acd4afd07eb1761c2b141e1f64ecee8a9a`

```text
PROFILE p100000_10000
PROFILE p1000000_10000
Receipt: /tmp/claude-1000/s/276299871715/scratchpad/usg-e2-08b.Z2XFKgAM/usg-e2-rolling-edge-b9a06f11f6b9.json
Traceback (most recent call last):
  File "/tmp/claude-1000/s/276299871715/scratchpad/usg-e2-08b.Z2XFKgAM/rolling-edge-discriminator.py", line 220, in <module>
    if __name__=='__main__':main()
                            ^^^^^^
  File "/tmp/claude-1000/s/276299871715/scratchpad/usg-e2-08b.Z2XFKgAM/rolling-edge-discriminator.py", line 163, in main
    sql(db,"SET statement_timeout='120s';\n"+h.schema(),'-v',f'n={history}','-v','accounts=10000',timeout=240)
  File "/tmp/claude-1000/s/276299871715/scratchpad/usg-e2-08b.Z2XFKgAM/rolling-edge-discriminator.py", line 132, in sql
    return run(['docker','exec','-i',cid,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',db,*extra],data=q,timeout=timeout).stdout.strip()
           ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
  File "/tmp/claude-1000/s/276299871715/scratchpad/usg-e2-08b.Z2XFKgAM/policy-discriminator.py", line 269, in run
    raise RuntimeError(f'{cmd[:4]} exit={p.returncode}: {p.stderr[-3000:]}')
RuntimeError: ['docker', 'exec', '-i', '68c4105cbb62d667141d9a7a3940055ea7290fd4ecb93f4151db7ecc357028fd'] exit=2: server closed the connection unexpectedly
	This probably means the server terminated abnormally
	before or while processing the request.
connection to server was lost


```

## Docker events

SHA-256 `b5e067553c08132210549566821e70a11730ba0f4f731593ae418e7019a4116a`

```text
1796659315 create exit=<no value>
1796659315 start exit=<no value>
1796659359 oom exit=<no value>
1796659359 kill exit=<no value>
1796659359 die exit=137
1796659359 destroy exit=<no value>
1796659359 oom usg-e2-spec-b9a06f11f6b9

```

## Kernel OOM lines

SHA-256 `4a3e736435be3010add758793ef871b6ec4794b8d8f0030b4274c101852f99fb`

```text
[Mon Dec  7 17:53:27 2026] postgres invoked oom-killer: gfp_mask=0x100cca(GFP_HIGHUSER_MOVABLE), order=0, oom_score_adj=0
[Mon Dec  7 17:53:27 2026]  oom_kill_process+0x106/0x230
[Mon Dec  7 17:53:27 2026] Memory cgroup stats for /wsl-user/distro-23053/docker/68c4105cbb62d667141d9a7a3940055ea7290fd4ecb93f4151db7ecc357028fd:
[Mon Dec  7 17:53:27 2026] [  pid  ]   uid  tgid total_vm      rss rss_anon rss_file rss_shmem pgtables_bytes swapents oom_score_adj name
[Mon Dec  7 17:53:27 2026] oom-kill:constraint=CONSTRAINT_MEMCG,nodemask=(null),cpuset=68c4105cbb62d667141d9a7a3940055ea7290fd4ecb93f4151db7ecc357028fd,mems_allowed=0,oom_memcg=/wsl-user/distro-23053/docker/68c4105cbb62d667141d9a7a3940055ea7290fd4ecb93f4151db7ecc357028fd,task_memcg=/wsl-user/distro-23053/docker/68c4105cbb62d667141d9a7a3940055ea7290fd4ecb93f4151db7ecc357028fd,task=postgres,pid=9068,uid=999
[Mon Dec  7 17:53:27 2026] Memory cgroup out of memory: Killed process 9068 (postgres) total-vm:1640816kB, anon-rss:640028kB, file-rss:9896kB, shmem-rss:133640kB, UID:999 pgtables:3176kB oom_score_adj:0

```

## Run record

SHA-256 `7e8d9025c32ede534be4cb82184066e83a4d796682ff4dfc45fe6264c7895495`

```text
exit=1 elapsed_s=45 start=1796659314 end=1796659359

```
