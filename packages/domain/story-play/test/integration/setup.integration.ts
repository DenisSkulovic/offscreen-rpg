import { describe, it } from 'vitest';

describe('the setup', () => {
  it.todo('SP-358 a start admits the first setup step and no opening step');
  it.todo(
    'SP-359 a setup ends with documents and no passage, and nothing starts after it',
  );
  it.todo(
    'SP-360 a setup is given its own Library as empty, whatever an earlier one left',
  );
  it.todo(
    'SP-361 a published setup replaces the one before, and a failed one leaves it',
  );
  it.todo(
    'SP-362 a submission of a setup is checked against the replacement that would be published',
  );
  it.todo(
    'SP-363 a published setup finishes its step in every read, in a repeated publication and in recovery',
  );
  it.todo(
    'SP-364 another setup names the latest setup step, and is refused while one is being written',
  );
  it.todo(
    'SP-365 the Story Prompt can be changed until the story begins, which starts and costs nothing',
  );
  it.todo(
    'SP-366 a decision is open while the prompt differs from the one written for and the one kept for',
  );
  it.todo('SP-367 keeping the setup closes the decision');
  it.todo(
    'SP-368 the first passage names the current setup, and waits for an open decision',
  );
  it.todo(
    'SP-369 each command sent again has no new effect, and of commands sent together none acts on an old state',
  );
  it.todo(
    'SP-370 an old retry of a setup is refused once it could replace what came later',
  );
  it.todo('SP-371 passage 0 stands for the current setup');
  it.todo(
    'SP-372 only the newest version by the current setup is given with passage 0',
  );
  it.todo(
    'SP-373 the story view tells the state of the setup, an open decision and each maximum',
  );
  it.todo(
    'SP-378 a start and the list tell a setup being written, failed and ready apart',
  );
  it.todo(
    'SP-374 a setup has the cap of the former opening, and the opening that of a continuation',
  );
  it.todo(
    'SP-375 the inspection of a setup shows what it published, also when it was replaced',
  );
  it.todo(
    'SP-376 the database refuses a second opening, a repeated setup number and a setup of another story',
  );
  it.todo(
    'SP-377 an erasure empties the documents at hand of every setup, and nothing else changes them',
  );
});
