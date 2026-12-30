// Specification: whether the next step could carry a passage and the documents at hand (SP-231).
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { composeOrientation } from '@offscreen/storyteller';
import type { Proposal } from '../../schemas/proposal.schema.js';
import { nextStepProblems } from './next-input.rules.js';

const sound: Pick<Proposal, 'options'> = {
  options: [{ label: 'Wait' }, { label: 'Go' }],
};

/** The scene with the longest word of every list. */
const longestScene = {
  base: '#000000',
  second: '#000000',
  light: '#000000',
  direction: 'around',
  spread: 'focused',
  haze: 'faint',
  texture: 'organic',
};

describe('the input the next step could carry', () => {
  const next = {
    capture: { direction: 'A lighthouse.', references: [] },
    policy: { steps: 40, toolCalls: 80, tokens: 200_000 },
    atHand: [] as { path: string; text: string }[],
  };
  /** The bytes a refusal says the next step would be given. */
  const given = (problems: string[]) =>
    Number(/would be given (\d+) bytes/.exec(problems[0] ?? '')?.[1]);

  it('SP-231 the largest input that fits is taken, and one byte more is refused with its size and the bound', () => {
    const at = (length: number) =>
      nextStepProblems(next, sound.options, 'x'.repeat(length));
    const fits = 98_304 - (given(at(98_304)) - 98_304);
    assert.deepEqual(at(fits), []);
    assert.match(
      at(fits + 1)[0] ?? '',
      /^passage: the next step would be given 98305 bytes .* can take 98304/,
    );
  });

  it('SP-231 SP-62 an empty passage is judged by what else the next step is given', () => {
    assert.deepEqual(nextStepProblems(next, sound.options, ''), []);
    const heavy = { path: 'world/a.md', text: 'x'.repeat(98_304) };
    assert.match(
      nextStepProblems({ ...next, atHand: [heavy] }, sound.options, '')[0] ??
        '',
      /^atHand: /,
    );
  });

  it('SP-231 the option with the most bytes stands for the one chosen', () => {
    const size = (options: Proposal['options']) =>
      given(nextStepProblems(next, options, 'x'.repeat(98_304)));
    const long = { label: 'a'.repeat(100) };
    const heavy = { label: 'é'.repeat(80), risk: 'é'.repeat(10) };
    assert.equal(size([long, heavy]), size([heavy]));
    assert.ok(size([long, heavy]) > size([long]));
  });

  it('SP-408 SP-231 the words the next step is given are counted, with the longest passage number', () => {
    const passage = 'x'.repeat(98_304);
    const { userInput } = composeOrientation(
      { instructions: '', hasSkills: false },
      {
        direction: next.capture.direction,
        task: {
          kind: 'continuation',
          latestPassage: passage,
          latestNumber: 2_147_483_646,
          latestScene: JSON.stringify(longestScene),
          chosenOption: 'Wait',
        },
        atHand: [],
        references: [],
        limits: { ...next.policy, callsPerStep: 16 },
      },
    );
    assert.match(userInput, /You are writing passage 2147483647\./);
    assert.equal(
      given(nextStepProblems(next, sound.options, passage)),
      Buffer.byteLength(userInput),
    );
  });

  it('SP-397 SP-231 the line of the last scene counts at its greatest length', () => {
    const passage = 'x'.repeat(98_304);
    const bytes = (latestScene: string) =>
      Buffer.byteLength(
        composeOrientation(
          { instructions: '', hasSkills: false },
          {
            direction: next.capture.direction,
            task: {
              kind: 'continuation',
              latestPassage: passage,
              latestNumber: 2_147_483_646,
              latestScene,
              chosenOption: 'Wait',
            },
            atHand: [],
            references: [],
            limits: { ...next.policy, callsPerStep: 16 },
          },
        ).userInput,
      );
    const counted = given(nextStepProblems(next, sound.options, passage));
    assert.equal(counted, bytes(JSON.stringify(longestScene)));
    assert.equal(counted - bytes('"neutral"'), 121);
  });

  it('SP-231 documents at hand that would not fit are named as the part to shorten', () => {
    const text = 'x'.repeat(50_000);
    const atHand = ['world/a.md', 'world/b.md'].map((path) => ({ path, text }));
    const problems = (count: number) =>
      nextStepProblems(
        { ...next, atHand: atHand.slice(0, count) },
        sound.options,
        'Fog.',
      );
    assert.deepEqual(problems(1), []);
    assert.match(problems(2)[0] ?? '', /^atHand: .* can take 98304/);
  });
});
