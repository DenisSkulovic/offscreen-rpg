# INFRA-D01 | Release installation refinement

2026-12-03, owner directed continuation after publishing initial dossier at `ab9b93e7fa8f4201a635bdc29ef8bb357e3bc40d`. Review baseline main `ec72419fd9c71329ec94043064d39ad33447ece4`. DB-D01 now established.

Additional High findings: name-only stack teardown (I08), broad credential distribution/shared migration/runtime Secret and namespace adoption (I09), inconsistent image selection and retired status/acceptance obligations (I10). Proposed native create-only app installation, explicit separate platform provisioning, three generation image refs, single migration Job with separate DDL credential, zero-replica Worker until real role, route created last, UID-preconditioned authorized teardown and small nonsecret ownership record. No automatic resume, rollback, adoption or reset.

[Release refinement](../../../designs/archive/application-deployment/RELEASE.md) contains sources, native documentation references, proposed command and failure contracts, caller map and proof gates. These are designer proposals, not owner-ratified decisions. Full local executable census and exact DB/Helm/Gateway/Worker/OBS convergence remain outstanding. No native test, render, cluster read/write or implementation performed. No queue or other design edit.
