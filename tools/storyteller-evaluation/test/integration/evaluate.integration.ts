// What the command is to promise once it keeps a record of what it played. Each line moves to the spec
// of its owner when that file is written (REQUIREMENTS.md, Services).
import { test } from 'vitest';

test.todo(
  'EVL-49 A run plans three trials of every case that is not held out, unless an option says otherwise',
);
test.todo('EVL-52 A run names the held-out cases that it left out');
test.todo(
  'EVL-29 A run is complete only with exactly one result for each planned case and trial',
);
test.todo(
  'EVL-35 A run with chosen cases or fewer than three trials is called partial',
);
test.todo(
  'EVL-30 The record of a run names the commit and whether files were changed since',
);
test.todo(
  'EVL-43 The record holds one digest of all the cases as they were read',
);
test.todo(
  'EVL-44 The record holds the route of the model and the planned cases and trials',
);
test.todo(
  'EVL-31 The result of each trial holds the digest of its case, with the history, and a digest of the answers that were played',
);
test.todo(
  'EVL-45 The result holds the identity of each attempt and the SHA-256 of every request to the model',
);
test.todo(
  'EVL-46 The result holds for each step, those of the history included, how it ended, the passage, the options, whether the story ended, the Library and the replies received',
);
test.todo(
  'EVL-56 The result holds the Story Prompt as the story keeps it, and the Library before the first measured step',
);
test.todo('EVL-47 The result names each expectation as kept or missed');
test.todo(
  'EVL-32 The result holds the model that answered, the calls, the tokens and the cost, as the inspection of the trial’s story gives them',
);
test.todo('EVL-34 A file that exists is never overwritten by a record');
test.todo('EVL-38 at most four trials run at once');
test.todo('EVL-61 --trials plans another number of trials of each case');
test.todo('EVL-63 --held-out plays the held-out cases and no other');
