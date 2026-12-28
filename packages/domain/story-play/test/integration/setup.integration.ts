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
    'SP-362 a setup is checked against the replacement to be published and for its fit into the first passage',
  );
  it.todo(
    'SP-363 a published setup finishes its step in every read, in a repeated publication and in recovery',
  );
  it.todo(
    'SP-364 another setup names the latest setup step and is written with the current prompt',
  );
  it.todo(
    'SP-365 the Story Prompt can be changed until the story begins, which starts and costs nothing',
  );
  it.todo(
    'SP-366 a decision is open while the prompt differs from the one written for and the one kept for',
  );
  it.todo(
    'SP-367 keeping the setup closes the decision, and is not possible while another is being written',
  );
  it.todo(
    'SP-368 the first passage names the current setup and is written with the current prompt',
  );
  it.todo(
    'SP-369 each command sent again is answered as before, also when the state has moved on',
  );
  it.todo(
    'SP-370 an old retry of a setup is refused once it could replace what came later',
  );
  it.todo('SP-371 passage 0 stands for the current setup');
  it.todo(
    'SP-372 only the newest version by the current setup is given, with passage 0',
  );
  it.todo(
    'SP-373 the story view tells the state of the setup, an open decision and each possible command',
  );
  it.todo(
    'SP-374 a setup, an opening and a continuation each have their cap and work limits',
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
  it.todo(
    'SP-378 a start and the list tell a setup being written, ready and failed apart',
  );
  it.todo(
    'SP-379 a new command is refused with the first reason in the stated order',
  );
  it.todo(
    'SP-380 a setup without a document, or with more than 128, is refused for correction',
  );
  it.todo(
    'SP-381 a setup that no longer fits with the changed prompt cannot be kept',
  );
  it.todo(
    'SP-382 of commands sent at the same time none acts on a state that another has changed',
  );
  it.todo(
    'SP-383 who may play reads the current Story Prompt and the one to go back to',
  );
});
