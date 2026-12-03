# OBS-D01-ESM-OPT | esmHook option on startTelemetry

**Note:** `startTelemetry` gains `esmHook?: boolean` (default true) for hosts such as Next standalone that cannot trace the hook package; offline PASS.

**Status:** Done on `implementation/observability`. Found by Web O1 native standalone smoke (hook package missing from the traced output). Same source already joined on the Web branch.
