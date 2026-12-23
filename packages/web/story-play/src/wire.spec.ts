import { describe, expect, it } from 'vitest';
import {
  acknowledgementSchema,
  changeNoticeSchema,
  problemSchema,
} from './wire';

describe('wire', () => {
  it('SPW-7 keeps the maximum a refusal carries, and refuses one that is not an amount', () => {
    const refusal = { status: 409, code: 'maximum_changed' };
    expect(
      problemSchema.parse({ ...refusal, maximum: '20000' }),
    ).toHaveProperty('maximum', '20000');
    expect(problemSchema.parse(refusal)).not.toHaveProperty('maximum');
    expect(
      problemSchema.safeParse({ ...refusal, maximum: 'twenty' }).success,
    ).toBe(false);
  });

  it('SPW-12 takes any object as an acknowledgement, and nothing that is not one', () => {
    expect(acknowledgementSchema.safeParse({ stepId: 'x' }).success).toBe(true);
    expect(acknowledgementSchema.safeParse('ok').success).toBe(false);
  });

  it('SPW-26 a change notice must name its story', () => {
    expect(changeNoticeSchema.safeParse({ storyId: 's' }).success).toBe(true);
    expect(changeNoticeSchema.safeParse({ storyId: 1 }).success).toBe(false);
  });
});
