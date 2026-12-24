import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  scriptedDatabase,
  type ExpectedStatement,
  type ScriptedAnswer,
} from '@offscreen/db/testing';
import { STORY } from '../../test/fixtures/illustration-fixtures.js';
import { StorySettingRepository } from './story-setting.repository.js';

it('SP-120 SP-140 a story is live or inspected only when its start wrote so', async () => {
  const setting = (rows: ScriptedAnswer) => {
    const expected: ExpectedStatement = {
      statement: 'from "story_setting"',
      answer: rows,
    };
    return new StorySettingRepository().findSetting(
      scriptedDatabase([expected]).db,
      STORY,
    );
  };
  assert.deepEqual(await setting([{ mode: 'live', inspect: false }]), {
    mode: 'live',
    inspect: false,
  });
  assert.deepEqual(await setting([{ mode: 'scripted', inspect: true }]), {
    mode: 'scripted',
    inspect: true,
  });
  assert.equal(await setting([]), undefined);
});

it('SP-120 a story that was started has a mode; one without a setting is a defect', async () => {
  const { db } = scriptedDatabase([
    { statement: 'from "story_setting"', answer: [] },
  ]);
  await assert.rejects(
    new StorySettingRepository().readMode(db, STORY),
    /has no setting/,
  );
});
