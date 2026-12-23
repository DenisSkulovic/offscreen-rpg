import { describe, expect, it } from 'vitest';
import {
  acknowledgementSchema,
  devCapabilitiesSchema,
  problemSchema,
} from './wire';

describe('the answers this package parses itself', () => {
  it('STW-34 keeps the maximum of a problem document, and refuses a malformed one', () => {
    const body = { type: 'about:blank', status: 409, code: 'maximum_changed' };
    expect(problemSchema.parse({ ...body, maximum: '2000000' })).toMatchObject({
      maximum: '2000000',
    });
    expect(problemSchema.safeParse({ ...body, maximum: 5 }).success).toBe(
      false,
    );
  });

  it('STW-12 offers a developer control only where the answer says true', () => {
    expect(devCapabilitiesSchema.safeParse({ inspect: true }).data).toEqual({
      inspect: true,
      hold: false,
    });
    for (const body of [null, 'yes', { inspect: 'true', hold: 1 }]) {
      expect(devCapabilitiesSchema.safeParse(body).data).toEqual({
        inspect: false,
        hold: false,
      });
    }
  });

  it('STW-24 takes any object as the acknowledgement of a command', () => {
    expect(acknowledgementSchema.safeParse({ anything: 1 }).success).toBe(true);
    expect(acknowledgementSchema.safeParse('ok').success).toBe(false);
  });
});
