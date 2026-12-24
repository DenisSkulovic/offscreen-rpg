import { describe, expect, it } from 'vitest';
import { acknowledgementSchema, changeNoticeSchema } from './wire';

describe('wire', () => {
  it('SPW-12 takes any object as an acknowledgement, and nothing that is not one', () => {
    expect(acknowledgementSchema.safeParse({ stepId: 'x' }).success).toBe(true);
    expect(acknowledgementSchema.safeParse('ok').success).toBe(false);
  });

  it('SPW-26 a change notice must name its story', () => {
    expect(changeNoticeSchema.safeParse({ storyId: 's' }).success).toBe(true);
    expect(changeNoticeSchema.safeParse({ storyId: 1 }).success).toBe(false);
  });
});
