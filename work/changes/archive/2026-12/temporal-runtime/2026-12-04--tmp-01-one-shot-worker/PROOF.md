# TMP-01 | assigned proof

Current: NOT RUN against installed SDK. Prior specimen experiment 17/17 controlled doubles PASS only, not this Change. At join: package typecheck, package test (build plus all unit files), `git diff --check`; retain existing client/host tests. Verify direct `/client` closure does not load native Worker (inspect imports and installed module resolution). No test infrastructure dependency added.

| Discriminator | Expected |
| --- | --- |
| Missing/blank route, connection override, plugins nonempty, no registrations, both workflow sources | No connect/create |
| Activity-only, workflow-only, combined; explicit native options | Accepted; supplied namespace/queue and owned connection, no address in Worker options; no input mutation |
| Connect rejects; create rejects | No phantom close; one acquired connection close; primary and cleanup distinct errors retained in order |
| Abort before/during connect | No create/run; close acquired connection once |
| Abort during create | One run; native shutdown requested; returned closing handle; close shared |
| Normal intentional drain | One shutdown; no connection close until fulfilled run + STOPPED; same close promise |
| Unexpected clean stop | Failed termination, no illegal shutdown; close connection then return failure |
| Run reject, sync throw, shutdown throw, invalid state | Failure; no unsafe release; no unhandled rejection |
| Connection close fails | Failure not retried; same close promise |

No real server or pod in unit proof. ChatGPT/owner owns native acceptance after consuming app/qualification work. Do not claim that a passing local double proves SDK or crash recovery.
