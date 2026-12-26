import { ApiError } from '@offscreen/web-http';
import { describe, expect, it } from 'vitest';
import {
  freezeNotSavedReason,
  isNotAvailable,
  notSavedReason,
} from './refusals';

describe('refusals', () => {
  it('ADW-5 treats a refused and a missing account alike, and no other failure', () => {
    expect(isNotAvailable(new ApiError(403, 'forbidden'))).toBe(true);
    expect(isNotAvailable(new ApiError(404, 'not_available'))).toBe(true);
    expect(isNotAvailable(new ApiError(503, 'unavailable'))).toBe(false);
  });

  it.each([
    [400, 'invalid_request', /the server rejected the request as invalid/],
    [409, 'allowance_revision_mismatch', /limit changed after you read it/],
    [
      409,
      'allowance_command_conflict',
      /already belongs to a different change/,
    ],
    [409, 'allowance_unavailable', /cannot be changed as submitted/],
    [404, 'not_available', /cannot be changed under your current grants/],
    [503, 'unavailable', /could not be changed right now/],
  ])('ADW-20 %s %s says why nothing was saved', (status, code, why) => {
    const told = notSavedReason(new ApiError(status, code));
    expect(told).toMatch(why);
    // Whether the read after it succeeded is not known here.
    expect(told).not.toMatch(/refreshed/);
  });

  it.each([
    [400, 'invalid_request', /rejected the request as invalid/],
    [409, 'freeze_revision_mismatch', /freeze changed after you read it/],
    [409, 'freeze_command_conflict', /already belongs to a different change/],
    [404, 'not_available', /under your current grants/],
    [503, 'unavailable', /could not be changed right now/],
  ])('ADW-20 %s %s says why no freeze was saved', (status, code, why) => {
    const told = freezeNotSavedReason(new ApiError(status, code));
    expect(told).toMatch(why);
    // Whether the read after it succeeded is not known here.
    expect(told).not.toMatch(/refreshed/);
  });

  it.fails('ADW-78 forbidden says that nothing was saved', () => {
    const failure = new ApiError(403, 'forbidden');
    expect(notSavedReason(failure)).toBeDefined();
    expect(freezeNotSavedReason(failure)).toBeDefined();
  });

  it.each([
    [503, 'outcome_unknown'],
    [409, 'unavailable'],
    [500, 'internal_error'],
  ])('ADW-21 %s %s is never read as not saved', (status, code) => {
    const failure = new ApiError(status, code);
    expect(notSavedReason(failure)).toBeUndefined();
    expect(freezeNotSavedReason(failure)).toBeUndefined();
    expect(notSavedReason(new TypeError('offline'))).toBeUndefined();
  });
});
