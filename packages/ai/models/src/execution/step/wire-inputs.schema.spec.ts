import { expect, test } from 'vitest';
import { wireSettingsSchema } from './wire-inputs.schema.js';

test('MOD-191 MOD-193 the settings keep the value of each named member and drop every other one', () => {
  const settings = {
    max_tokens: 5,
    tool_choice: 'auto',
    provider: { only: ['a-host'] },
    usage: { include: true },
    reasoning: { effort: 'none' },
    stream: true,
    stream_options: { include_usage: true },
  };

  const kept = wireSettingsSchema.parse({
    ...settings,
    model: 'some/model',
    messages: [{ role: 'user', content: 'a private word' }],
    tools: [{ function: { name: 'read' } }],
    response_format: { type: 'json_schema' },
  });

  expect(kept).toStrictEqual(settings);
});
