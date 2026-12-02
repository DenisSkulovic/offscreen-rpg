# D04-E1-22 | Frozen source map

Paths relative to campaign-authority at baseline. Verify 21 affects no owned source before dispatch.

| Path | Git blob | Exact anchors |
| --- | --- | --- |
| src/server/opening-driver.ts | 9cfbe07e2c424b952da847c877962ce386f7ec15 | 51–65 hook/fence/result; 82–85 mapFailure; 220–235 ordinary/recovery entries; 240–335 admitCore; 338–340 fail1 |
| src/server/recovery.ts | fa80a70388a5cae0b310e4595c86fff89ef78d28 | 453–467 consume/final fence; 478–495 opening recovery |
| src/server/decision.ts | ebf3c4047590aeb46388e843f80a6485354c1967 | 218–257 post-charge abort pattern |
| src/server/transactions.ts | 842f144fbed605a166949e474ddc25194bf9aac0 | 52–98 actual managed wrapper; 120–143 SQL clock fence |
| src/server/locks.ts | a2228bf502d76d786594c6b519bea45861d3c2d0 | ordered lock plan; operation lock |
| src/server/rows.ts | baffe1ddb95a10e3dd98f9e1df91718ba325e4db | decodeOperationRow; selectOne/lookupOperationById; isLegalTransition |
| src/server/tuples.ts | ff387cbc135a8531c6267c6583b0870074873c48 | OpeningPrepared [4] exact prep ID; parseSetup/parseCapture/parsePermit |
| test/fixture/opening.ts | 3d78f2746598378e606f54e547dcbe388cf05a6d | verifyOpening 299–328 checks exact original prep/refs, installs root; returned non-ok is not guaranteed nonmutating |
| test/fixture/recovery.ts | 0ba08212e9e4cfbd6ec62a6027fa90e5be119445 | loadSlots plain read 140–146; storePermitConsume locks exact owner/op row and checks reserved latest, exact permit/host/subject/generation, 1 affected row |

DB `packages/db/src/transaction/errors.ts` actual DatabaseTransactionError(category,message,cause), application cause wrapping; execute.ts returns committed callback result or classified rejection. Public `@offscreen/db` exports the class. CUSTODY §4.4, FIXTURE §1, PHYSICAL §4, CONSTRUCTION §4.1 control. Selected consume happens atomically with final writes; use original pre-CAS operation version retained under owner/op lock, not post-admit version. No new storage or public surface.
