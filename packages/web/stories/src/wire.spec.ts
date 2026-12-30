import { describe, expect, it } from 'vitest';
import { acknowledgementSchema, devCapabilitiesSchema } from './wire';

describe('the answers this package parses itself', () => {
  it('STW-48 offers a developer control only where the answer says true', () => {
    expect(devCapabilitiesSchema.safeParse({ inspect: true }).data).toEqual({
      inspect: true,
    });
    for (const body of [null, 'yes', { inspect: 'true', hold: 1 }]) {
      expect(devCapabilitiesSchema.safeParse(body).data).toEqual({
        inspect: false,
      });
    }
  });

  it('STW-24 takes any object as the acknowledgement of a command', () => {
    expect(acknowledgementSchema.safeParse({ anything: 1 }).success).toBe(true);
    expect(acknowledgementSchema.safeParse('ok').success).toBe(false);
  });
});
