// One application process for OBS-74, run by Node itself: starts telemetry with traces, publishes
// one message inside a span to a queue of its own on the broker of argv[2], and prints the span's
// trace and the headers the message arrived with.
import { trace } from '@opentelemetry/api';
import { z } from 'zod';
import { startTelemetry } from '../dist/src/telemetry/telemetry.module.js';

const input = z
  .object({ endpoint: z.string(), url: z.string() })
  .parse(JSON.parse(process.argv[2] ?? ''));
const telemetry = startTelemetry({
  serviceName: 'probe-service',
  enabled: true,
  traces: true,
  endpoint: input.endpoint,
});
// Loaded after the start, as every application does.
const { connect } = await import('amqplib');

const connection = await connect(input.url);
const channel = await connection.createConfirmChannel();
const { queue } = await channel.assertQueue('', { exclusive: true });
const traceId = await trace
  .getTracer('probe')
  .startActiveSpan('publishing', async (span) => {
    channel.sendToQueue(queue, Buffer.from('{}'));
    await channel.waitForConfirms();
    span.end();
    return span.spanContext().traceId;
  });
const message = await channel.get(queue, { noAck: true });
await connection.close();
await telemetry.shutdown();
process.stdout.write(
  JSON.stringify({
    traceId,
    headers: message === false ? {} : message.properties.headers,
  }),
);
