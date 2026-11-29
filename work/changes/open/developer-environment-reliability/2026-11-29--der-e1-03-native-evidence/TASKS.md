# DER-E1-03 | dispatch

After joined 01+02 receipts. T01 → T02 → T03, serial shared native fixture ownership.

## T01 | Native process custody and initial/park gate
Write `AW/test/qualification-native.mjs` `loadOwners`, `observe` process part and inventory/ports; `AW/test/qualification.mjs` initial/park gates only; `AW/test/qualification-native.test.mjs`, `AW/test/qualification.test.mjs`. Anchors: observe 375–444, driver initial 685–689 and park custody 1135–1156; 01 export. Implement EXECUTION §1. Run two fixture files. Receipt: null lease active never processesStopped; parked with both gone and verified zero passes; missing/corrupt/unreadable or live forward refuses. No invented session/lease or native operation.

## T02 | Live Pod/container evidence fences
After T01. Write `AW/test/qualification-native.mjs` `remember`, `podInfo`, `generationOf`, `logs.collect`, `metrics.capture`, `criTerminated`, `shutdown.collect`; `AW/test/qualification-native.test.mjs`. Initial anchors 250–275, 353–394, 490–641. Implement EXECUTION §§2–3. Fake UID/container changes, timeout/truncation and actual cgroup limit; no actual kubectl. Preserve current budgets and oracle. Run native fixture. Receipt: same Pod UID/new container fails, old name replacement fails, complete valid sample still passes.

## T03 | Retained watcher log proof and joined fixtures
After T02. Write `AW/test/qualification-watch.mjs`, `AW/test/qualification-native.mjs` retained log read only, `AW/test/qualification-native.test.mjs`; `AW/test/qualification.test.mjs` if needed for exact retained-proof fixture. Anchors watcher `summarizePodEvent`, `runWatcher`/`follow`, native `readWatch`/`shutdown.collect`. Implement EXECUTION §4. Run PROOF, keep previous raw log and journal format readable as historical, do not accept them as a fresh complete candidate. Receipt exact fake watch lifecycle and no silent truncated/mixed stream. Stop on required evidence ambiguity instead of weakening gate.
