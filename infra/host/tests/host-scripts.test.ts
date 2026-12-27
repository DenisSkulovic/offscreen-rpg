// Specification tests of the workstation check and setup: infra/host/REQUIREMENTS.md (HST).
// Only what is not built is named here; the built statements are verified by inspection.
import { test } from 'vitest';

test.todo('HST-2 a fault of Docker does not hide the others');
test.todo('HST-7 a Helm of an unsupported version is named as the fault');
test.todo(
  'HST-8 the absence of a tool that only the release needs is no failure',
);
test.todo('HST-9 asking for the version of pnpm downloads nothing');
test.todo('HST-11 setup says why it refuses an argument');
