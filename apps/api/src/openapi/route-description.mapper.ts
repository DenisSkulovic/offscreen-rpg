import { applyDecorators, HttpCode } from '@nestjs/common';
import { ApiExtension, ApiOperation, ApiResponse } from '@nestjs/swagger';
import type { z } from 'zod';
import type { RefusalCode } from '../http/problems/refusal.rules.js';

/** Where a description keeps a route's own refusals until the document is completed. */
export const OWN_REFUSALS = 'x-refusals';

/** What a success answer may be, however deeply the operation marks it read-only. */
type ReadOnly<T> = T extends readonly (infer I)[]
  ? readonly ReadOnly<I>[]
  : T extends object
    ? { readonly [K in keyof T]: ReadOnly<T[K]> }
    : T;

type Described = Readonly<{
  /** What the route is for, in one line. */
  summary: string;
  /** What a caller must know beyond its inputs and answers. */
  details?: string;
  /** Its own refusals, none stated as `[]`; those every route of its kind shares are added to the document. */
  refuses: readonly RefusalCode[];
}>;

/** What a handler returns whose route answers with this schema. */
export type AnswerOf<A extends z.ZodType> = ReadOnly<z.output<A>>;

/** Accepts only a handler whose answer has the described shape. */
type Answering<T> = <
  H extends (...args: never[]) => ReadOnly<T> | Promise<ReadOnly<T>>,
>(
  target: object,
  key: string | symbol,
  descriptor: TypedPropertyDescriptor<H>,
) => void;

const ANSWER = 'The answer.';

const described = ({ summary, details, refuses }: Described) => [
  ApiOperation({
    summary,
    ...(details !== undefined && { description: details }),
  }),
  ApiExtension(OWN_REFUSALS, refuses),
];

/** Describes a route that answers JSON (API-80); `status` is also what it answers with, 200 unless stated. */
export function DescribeRoute<A extends z.ZodType>({
  answer,
  status,
  ...route
}: Described & Readonly<{ answer: A; status?: 200 | 202 }>): Answering<
  z.output<A>
> {
  return applyDecorators(
    ...described(route),
    ...(status === undefined ? [] : [HttpCode(status)]),
    ApiResponse({
      status: status ?? 200,
      description: ANSWER,
      standardSchema: answer,
    }),
  );
}

/** Describes a route that answers 204 and nothing else (API-80). */
export function DescribeEmpty(route: Described): MethodDecorator {
  return applyDecorators(
    ...described(route),
    ApiResponse({ status: 204, description: 'Done. No body.' }),
  );
}

/** Describes a route that answers an image or an event stream; `data` is the shape of one event (API-80). */
export function DescribeMedia({
  media,
  data,
  ...route
}: Described & Readonly<{ media: string; data?: z.ZodType }>): MethodDecorator {
  const schema = data?.['~standard'].jsonSchema.output({
    target: 'openapi-3.0',
  }) ?? { type: 'string', format: 'binary' };
  return applyDecorators(
    ...described(route),
    ApiResponse({
      status: 200,
      description: ANSWER,
      content: { [media]: { schema } },
    }),
  );
}
