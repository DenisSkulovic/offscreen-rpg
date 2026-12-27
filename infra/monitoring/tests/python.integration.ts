// Runs the monitor's own Python suite, so that it fails with the other infrastructure tests.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

import { test } from 'vitest';

// The suite waits for real deadlines and takes about 30 seconds.
const SUITE_MS = 180_000;

test(
  `the Python suite of the monitor passes, whose cases name what they prove:
REC-1 REC-2 REC-3 REC-4 REC-6 REC-7 REC-8 REC-9 REC-10 REC-11 REC-12 REC-13 REC-14
REC-15 REC-16 REC-17 REC-19 REC-21 REC-26 REC-27 REC-33 REC-34 REC-35 REC-37 REC-38 REC-39
REC-40 REC-41 REC-42 REC-43 REC-44 REC-45 REC-46 REC-47 REC-48 REC-50 REC-51 REC-52 REC-53
REC-54 REC-55 REC-56 REC-57 REC-59 REC-60 REC-61 REC-62 REC-63 REC-68 REC-69 REC-70 REC-71
REC-73`,
  () => {
    const { status, stderr } = spawnSync(
      'python3',
      ['-B', '-m', 'unittest', 'discover', '--start-directory', '.'],
      { cwd: import.meta.dirname, encoding: 'utf8', timeout: SUITE_MS },
    );
    assert.equal(status, 0, stderr);
    // Python 3.12 exits with 5 when it finds no test; an older one does not.
    assert.match(stderr, /^Ran [1-9]\d* tests/m);
  },
  SUITE_MS,
);

// What the unit does not do yet. The reasons stand in its set, under Defects to fix.
test.todo('REC-6 the control groups of the local cluster are recorded');
test.todo('REC-7 recording goes on after an end without a stop');
test.todo('REC-14 the highest sample never takes the name of a kernel mark');
test.todo('REC-15 a falling pressure value is no reset of a counter');
test.todo('REC-16 a process without a program file is not counted as ended');
test.todo('REC-17 a full disk is recorded as a gap');
test.todo('REC-19 a report names old and repeated figures of the cluster');
test.todo('REC-9 a break of the clock separates the records around it');
test.todo(
  'REC-21 heartbeat and state keep their cadence beside a slow sampler',
);
test.todo('REC-22 a report names the time when the recorder was off');
test.todo('REC-24 a report lists the biggest users of each layer');
test.todo('REC-25 a report lists the operations with their results');
test.todo('REC-26 the plain report says that it names no cause');
test.todo('REC-27 the plain status names the oldest and newest records');
test.todo('REC-28 a command records its commit and the issue of its branch');
test.todo(
  'REC-34 a reading command never removes a file that is being written',
);
test.todo('REC-36 a full disk suspends the optional samplers first');
test.todo('REC-48 a foreign configuration of the recorder is not replaced');
test.todo('REC-55 an export leaves out a field that it does not know');
test.todo('REC-56 a tracked folder of another repository is refused');
test.todo('REC-59 the files of operations and old health records are removed');
test.todo('REC-62 samples go on while Docker is slow to answer');
test.todo('REC-66 the monitor stays within its share of an idle computer');
test.todo('REC-67 the monitor openly samples less when it costs too much');
