import { SetMetadata } from '@nestjs/common';
import type { z } from 'zod';
import type { RefusalCode } from '../http/problems/refusal.rules.js';

/** What a success answer may be, however deeply the operation marks it read-only. */
type ReadOnly<T> = T extends object
  ? { readonly [K in keyof T]: ReadOnly<T[K]> }
  : T;

type Described = Readonly<{
  /** What the route is for, in one line. */
  summary: string;
  /** What a caller must know beyond its inputs and answers. */
  details?: string;
  /** Its own refusals; those every route of its kind shares are added to the document. */
  refuses?: readonly RefusalCode[];
}>;

/** Accepts only a handler whose answer has the described shape. */
type Answering<T> = <
  H extends (...args: never[]) => ReadOnly<T> | Promise<ReadOnly<T>>,
>(
  target: object,
  key: string | symbol,
  descriptor: TypedPropertyDescriptor<H>,
) => void;

/** Describes a route that answers JSON (API-80); `status` is also what it answers with, 200 unless stated. */
export function DescribeRoute<T>(
  route: Described & Readonly<{ answer: z.ZodType<T>; status?: 202 }>,
): Answering<T> {
  return SetMetadata('route', route);
}

/** Describes a route that answers an image or an event stream; `data` is the shape of one event (API-80). */
export function DescribeMedia(
  route: Described & Readonly<{ media: string; data?: z.ZodType }>,
): MethodDecorator {
  return SetMetadata('route', route);
}
