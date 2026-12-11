// Synthetic writer environment on real disposable directories, plus a scripted LanguageModelV4 that records
// exactly what the model is shown. Test support only: not application code.
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { MockLanguageModelV4 } from 'ai/test';

export const LEGEND_LINES = 5000;
export function tree(
  files,
  root = mkdtempSync(join(tmpdir(), 'offscreen-ws-')),
) {
  for (const [path, bytes] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), bytes);
  }
  return root;
}
export const STORY = {
  'STORY_PROMPT.md': 'A tide-bound village; Steve keeps the lighthouse.\n',
  'passages/0001.md':
    '---\nid: doc-passage-0001\n---\nSteve trusts Bob.\nThe tide came in.\n',
  'characters/steve.md':
    '---\nid: doc-char-steve\n---\nSteve: keeper of the light.\n',
  'notes/old-outline.md': '---\nid: doc-outline\n---\nOutline v0.\n',
};
export const REFERENCE = {
  'legend.md':
    Array.from({ length: LEGEND_LINES }, (_, i) =>
      i === 350
        ? 'LEGEND_SENTINEL: the drowned bell rings twice.'
        : `Legend line ${i + 1}.`,
    ).join('\n') + '\n',
};
export const SKILLS = {
  'tide-voice/SKILL.md':
    '---\nname: tide-voice\ndescription: Voice and rhythm for tide scenes.\n---\nSKILL_BODY_SENTINEL: use short sentences; end on the water.\nSee references/examples.md.\n',
  'tide-voice/references/examples.md':
    'SKILL_REF_SENTINEL: "The sea took the steps one by one."\n',
};

/** Scripted model: emits one step per call; records every call's prompt and tool definitions. */
export function scriptedModel(steps) {
  const calls = [];
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      const k = calls.length;
      calls.push({ prompt: options.prompt, tools: options.tools });
      const step = steps[k] ?? { text: 'done' };
      const content = step.tool
        ? [
            {
              type: 'tool-call',
              toolCallId: `c${k}`,
              toolName: step.tool,
              input: JSON.stringify(step.input),
            },
          ]
        : [{ type: 'text', text: step.text }];
      return {
        content,
        finishReason: {
          unified: step.tool ? 'tool-calls' : 'stop',
          raw: undefined,
        },
        usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
        warnings: [],
      };
    },
  });
  return { model, calls };
}
/** Tool results as the model saw them, from the last recorded prompt. */
export function toolResults(calls) {
  const out = {};
  for (const m of calls.at(-1)?.prompt ?? [])
    if (m.role === 'tool')
      for (const p of m.content) out[p.toolCallId] = p.output;
  return out;
}
