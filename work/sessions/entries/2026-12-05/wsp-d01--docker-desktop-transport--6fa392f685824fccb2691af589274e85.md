# WSP-D01 | Native specimen transport correction

- Observed: owner ran the published durable Workspace specimen; it refused both active Docker Desktop `npipe:////./pipe/dockerDesktopLinuxEngine` and default `npipe:////./pipe/docker_engine` before container creation. The temporary config workaround did not change Windows CLI transport. Native proof NOT RUN.
- Correction: narrowly accept those two local pipes in the shared design-only harness, retain Unix socket support and all existing endpoint-override/isolation/cleanup guards, require Linux daemon before creating the test container. No product design, runtime, live database or deployment changes.
- Evidence: seven endpoint predicate cases passed locally; no Docker available in author runtime. Next: rerun the durable native specimen and record actual results.
