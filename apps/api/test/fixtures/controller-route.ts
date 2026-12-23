// What a controller's decorators declare for one route, and the schema of one of its parameters.
// Nest reads these when it serves a request; a controller called directly does not.
import assert from 'node:assert/strict';
import {
  GUARDS_METADATA,
  HEADERS_METADATA,
  HTTP_CODE_METADATA,
  ROUTE_ARGS_METADATA,
} from '@nestjs/common/constants.js';
import { Reflector } from '@nestjs/core';
import { z } from 'zod';

type Controller = abstract new (...args: never[]) => object;

/** The route method itself, without calling it. */
export function handlerOf(
  controller: Controller,
  method: string,
): () => unknown {
  const prototype: unknown = controller.prototype;
  assert.ok(typeof prototype === 'object' && prototype !== null);
  const handler: unknown = Object.getOwnPropertyDescriptor(
    prototype,
    method,
  )?.value;
  assert.ok(isMethod(handler), `no route method ${method}`);
  return handler;
}

const isMethod = (value: unknown): value is () => unknown =>
  typeof value === 'function';

/** The status, response headers and guards one route declares, its controller's guards first. */
export function declared(controller: Controller, method: string) {
  const reflector = new Reflector();
  const handler = handlerOf(controller, method);
  const headers =
    reflector.get<{ name: string; value: string }[] | undefined>(
      HEADERS_METADATA,
      handler,
    ) ?? [];
  const guards = [controller, handler].flatMap(
    (target) =>
      reflector.get<{ name: string }[] | undefined>(GUARDS_METADATA, target) ??
      [],
  );
  return {
    status: reflector.get<number | undefined>(HTTP_CODE_METADATA, handler),
    headers: Object.fromEntries(
      headers.map(({ name, value }) => [name, value]),
    ),
    guards: guards.map((guard) => guard.name),
  };
}

/** The schema the route validates its parameter at `position` with. */
export function parameterSchema(
  controller: Controller,
  method: string,
  position: number,
): z.ZodType {
  const parameters: unknown = Reflect.getMetadata(
    ROUTE_ARGS_METADATA,
    controller,
    method,
  );
  assert.ok(typeof parameters === 'object' && parameters !== null);
  const found = Object.values(parameters).find(
    (parameter: unknown) =>
      typeof parameter === 'object' &&
      parameter !== null &&
      'index' in parameter &&
      parameter.index === position,
  ) as unknown;
  assert.ok(typeof found === 'object' && found !== null && 'schema' in found);
  assert.ok(found.schema instanceof z.ZodType);
  return found.schema;
}
