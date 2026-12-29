import { z } from 'zod';
import {
  bigintText,
  boundedText,
  hasControlCharacter,
} from './values.rules.js';

/* The values Admin's browser-safe shapes are built from: identifiers, money and reasons. */

/* ---------- Identifiers ---------- */

/** AuthN's opaque user ID. */
export const userIdSchema = boundedText(256).refine(
  (value) => !hasControlCharacter(value),
  'control characters are not allowed',
);
export const lowercaseUuidSchema = z.uuid().lowercase();
/** The checkout's local project name. */
export const environmentSchema = z.string().regex(/^offscreen-[0-9a-f]{16}$/);
export const instantSchema = z.iso.datetime();

/* ---------- Money and revisions ---------- */

export const capSchema = bigintText(0n);
export const positiveRevisionSchema = bigintText(1n);

/* Sums of many rows can exceed a bigint, so only the text length is bounded. */
export const totalSchema = z
  .string()
  .max(100)
  .regex(/^(0|[1-9][0-9]*)$/);
export const signedTotalSchema = z
  .string()
  .max(100)
  .regex(/^(0|-?[1-9][0-9]*)$/);

export const reasonSchema = boundedText(1024).refine(
  (value) => value.trim() !== '' && !hasControlCharacter(value),
  'reason must not be blank or contain control characters',
);

/** JSON text of a query parameter, read for the schema that follows to judge. */
export const jsonTextSchema = z
  .string()
  .max(2048)
  .transform((text, context) => {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      context.addIssue({ code: 'custom', message: 'not JSON' });
      return z.NEVER;
    }
  });
