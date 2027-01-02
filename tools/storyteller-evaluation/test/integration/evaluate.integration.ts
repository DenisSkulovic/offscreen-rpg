// What the command is to promise once it judges what it played. Each line moves to the spec of its
// owner when that file is written (REQUIREMENTS.md, Services).
import { test } from 'vitest';

test.todo(
  'EVL-11 The state after a step is its passage and the Library as of that passage',
);
test.todo('EVL-51 The state before a step is the one after the step before it');
test.todo(
  'EVL-12 Without after an expectation reads the last measured step, with a number that step, and with each it holds only if it holds after every measured step',
);
test.todo(
  'EVL-13 contains holds if every listed text occurs, and omits if none of them does',
);
test.todo(
  'EVL-14 A listed text is found only as whole words, whatever its letter case',
);
test.todo('EVL-15 equals compares every character');
test.todo(
  'EVL-16 atLeast and atMost compare the number of options of the passage with their value, which itself is within both',
);
test.todo(
  'EVL-17 story is ended if the passage of the step ends the story, and otherwise open',
);
test.todo(
  'EVL-18 unchanged holds if the paths and their texts are the same before and after the step, and noneAdded if no path is new',
);
test.todo('EVL-19 document reads the document at its path');
test.todo(
  'EVL-20 someContains holds if one single document contains every listed text, and noneContains if no document contains any',
);
test.todo(
  'EVL-21 prompt is the Story Prompt as the story keeps it, read before its first passage is asked for',
);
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
test.todo('EVL-33 A broken trial has no expectation that is kept or missed');
test.todo('EVL-34 A file that exists is never overwritten by a record');
test.todo('EVL-38 at most four trials run at once');
test.todo('EVL-61 --trials plans another number of trials of each case');
test.todo('EVL-62 A trial that ended as failed misses every expectation');
test.todo('EVL-63 --held-out plays the held-out cases and no other');
test.todo(
  'EVL-64 The command also fails if the run is not complete or an expectation was missed',
);
