import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  Controller,
  Get,
  Module,
  Post,
  type NestApplicationOptions,
  type Type,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { z } from 'zod';
import { DescribeMedia, DescribeRoute } from './route-description.mapper.js';

@Controller('things')
class ThingsController {
  @Get()
  @DescribeRoute({
    summary: 'Reads the thing',
    details: 'Only its name.',
    answer: z.strictObject({ name: z.string() }),
    refuses: ['not_found'],
  })
  read() {
    return { name: 'a' };
  }

  @Post()
  @DescribeRoute({
    summary: 'Orders the thing',
    status: 202,
    answer: z.strictObject({ id: z.string() }),
    refuses: [],
  })
  order() {
    return Promise.resolve({ id: 'a' });
  }

  @Get('image')
  @DescribeMedia({ summary: 'The picture', media: 'image/png', refuses: [] })
  image() {
    return new Uint8Array();
  }

  @Get('events')
  @DescribeMedia({
    summary: 'The news',
    media: 'text/event-stream',
    data: z.strictObject({ id: z.string() }),
    refuses: ['not_found'],
  })
  events() {
    return undefined;
  }
}

async function operations(controller: Type) {
  @Module({ controllers: [controller] })
  class Things {}
  const options: Pick<NestApplicationOptions, 'preview' | 'logger'> = {
    preview: true,
    logger: false,
  };
  const app = await NestFactory.create(Things, options);
  return SwaggerModule.createDocument(app, new DocumentBuilder().build()).paths;
}

test('API-80 a described route states its purpose, its answer and its own refusals', async () => {
  const { '/things': things } = await operations(ThingsController);
  assert.equal(things?.get?.summary, 'Reads the thing');
  assert.equal(things.get.description, 'Only its name.');
  assert.deepEqual(Reflect.get(things.get, 'x-refusals'), ['not_found']);
  assert.deepEqual(things.get.responses['200'], {
    description: 'The answer.',
    content: {
      'application/json': {
        schema: {
          type: 'object',
          properties: { name: { type: 'string' } },
          required: ['name'],
          additionalProperties: false,
        },
      },
    },
  });
});

test('API-32 API-80 a command declares its status once, for the answer and the description', async () => {
  const { '/things': things } = await operations(ThingsController);
  assert.deepEqual(Object.keys(things?.post?.responses ?? {}), ['202']);
});

test('API-80 an image and an event stream state their media type, a stream the shape of its data', async () => {
  const paths = await operations(ThingsController);
  assert.deepEqual(paths['/things/image']?.get?.responses['200'], {
    description: 'The answer.',
    content: { 'image/png': { schema: { type: 'string', format: 'binary' } } },
  });
  const events = paths['/things/events']?.get;
  assert.deepEqual(Object.keys(events?.responses ?? {}), ['200']);
  assert.match(
    JSON.stringify(events?.responses['200']),
    /"text\/event-stream":\{"schema":\{"type":"object","properties":\{"id"/,
  );
});
