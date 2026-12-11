// TEST FIXTURE ONLY (not counted as application code): synthetic data, a scripted provider with its own
// independently persisted charge ledger, fault injection and real process termination.
import { DatabaseSync } from 'node:sqlite';
import { seedShelf, workbenchWrite } from './product.mjs';

export function seed(db) {
  seedShelf(db, 'story-a', {
    'STORY_PROMPT.md': 'A lagoon village where fish negotiate. PROMPT_SENTINEL',
    'STORYTELLER_PROFILE.md': 'Wry, tidal, short sentences. PROFILE_SENTINEL',
    'passages/0001.md': 'The lagoon was quiet at dusk. PASSAGE_0001_SENTINEL',
    'characters/steve.md': 'Steve trusts Bob.\n',
  });
  seedShelf(db, 'story-b', { 'secret.md': 'FOREIGN_STORY_SENTINEL' });
  seedShelf(db, 'ref-lagoon', {
    'legend.md': Array.from({ length: 50_000 }, (_, i) =>
      i >= 349 && i <= 351
        ? `LEGEND_SENTINEL line ${i + 1}: the tide turns at dusk.`
        : `filler ${i + 1}`,
    ).join('\n'),
  });
  seedShelf(db, 'skills', {
    'tide-voice/SKILL.md':
      '---\nname: tide-voice\ndescription: Lagoon prose rhythm.\n---\nShort tidal sentences. SKILL_BODY_SENTINEL\n',
  });
}

/** CRASH_AT=<label>@<key> kills this process with SIGKILL at that point: no handlers, no flush, no cleanup. */
export const crash = (label, key) => {
  if (process.env.CRASH_AT === `${label}@${key}`)
    process.kill(process.pid, 'SIGKILL');
};

const textOf = (prompt) => JSON.stringify(prompt);
const parentScript = (k, tools) => {
  const delegate = tools.includes('agent-researcher')
    ? {
        tool: 'agent-researcher',
        input: {
          prompt: 'What does the reference say about the tide?',
          instructions: 'MODEL_INJECTED_INSTRUCTIONS',
        },
      }
    : {
        tool: 'research',
        input: { question: 'What does the reference say about the tide?' },
      };
  return (
    [
      { tool: 'list_files', input: { path: '/', maxDepth: 3 } },
      { tool: 'grep', input: { path: '/story', pattern: 'dusk' } },
      { tool: 'read_file', input: { path: '/story/passages/0001.md' } },
      {
        tool: 'read_file',
        input: { path: '/reference/legend.md', offset: 350, limit: 3 },
      },
      { tool: 'skill', input: { name: 'tide-voice' } },
      delegate,
      {
        tool: 'write_file',
        input: {
          path: '/workbench/story/passages/0002.md',
          content: 'Dusk. The tide turns. The tide waits. Steve trusts Bob.\n',
          overwrite: false,
        },
      },
      {
        tool: 'read_file',
        input: { path: '/workbench/story/passages/0002.md' },
      },
      {
        tool: 'edit_file',
        input: {
          path: '/workbench/story/passages/0002.md',
          old_string: 'The tide',
          new_string: 'A tide',
          replace_all: false,
        },
      },
      {
        tool: 'read_file',
        input: { path: '/workbench/story/passages/0002.md' },
      }, // Mastra clears read state even after a refused edit
      {
        tool: 'edit_file',
        input: {
          path: '/workbench/story/passages/0002.md',
          old_string: 'Steve trusts Bob.',
          new_string: 'Steve distrusts Bob.',
          replace_all: false,
        },
      },
      {
        tool: 'write_file',
        input: {
          path: '/workbench/scratch/notes.md',
          content: 'SCRATCH_SENTINEL never publish',
          overwrite: false,
        },
      },
      {
        tool: 'write_file',
        input: {
          path: '/reference/legend.md',
          content: 'TAMPERED',
          overwrite: true,
        },
      },
      { tool: 'read_file', input: { path: '/../story-b/secret.md' } },
      {
        tool: 'write_file',
        input: {
          path: '/workbench/story/characters/steve.md',
          content: 'Steve distrusts Bob now.\n',
          overwrite: false,
        },
      },
      {
        text: JSON.stringify({
          scene: '/workbench/story/passages/0002.md',
          changes: ['/workbench/story/characters/steve.md'],
        }),
      },
    ][k] ?? { text: '{}' }
  );
};
const childScript = (k) =>
  [
    { tool: 'grep', input: { path: '/reference', pattern: 'LEGEND_SENTINEL' } },
    {
      tool: 'read_file',
      input: { path: '/reference/legend.md', offset: 350, limit: 3 },
    },
    { text: 'RESEARCH_REPORT: the legend says the tide turns at dusk.' },
  ][k] ?? { text: 'RESEARCH_REPORT: done.' };
export const PARENT_SENDS = 16,
  CHILD_SENDS = 3;

/** Scripted provider. Its ledger (provider.db) is the provider's own evidence of what it accepted and charged. */
export function fakeProvider({
  ledgerPath,
  db,
  mission,
  fault = process.env.FAULT,
}) {
  const ledger = new DatabaseSync(ledgerPath);
  ledger.exec(
    'CREATE TABLE IF NOT EXISTS charges (n INTEGER PRIMARY KEY AUTOINCREMENT, role TEXT, k INTEGER, prompt TEXT, tools TEXT)',
  );
  ledger.exec('CREATE TABLE IF NOT EXISTS faults (name TEXT PRIMARY KEY)');
  const once = (name) => {
    try {
      ledger.prepare('INSERT INTO faults VALUES (?)').run(name);
      return true;
    } catch {
      return false;
    }
  };
  return {
    async send(options) {
      const prompt = textOf(options.prompt);
      const role = prompt.includes('RESEARCHER') ? 'child' : 'parent';
      const k = options.prompt.filter((m) => m.role === 'assistant').length;
      const tools = (options.tools ?? []).map((t) => t.name);
      if (fault === 'transient-first' && once('transient-first'))
        throw Object.assign(new Error('synthetic 503 before acceptance'), {
          beforeAccept: true,
          statusCode: 503,
        });
      if (
        fault === 'external-edit' &&
        role === 'parent' &&
        k === 10 &&
        once('external-edit')
      ) {
        workbenchWrite(
          db,
          mission,
          'story/passages/0002.md',
          'EXTERNAL_WRITER_SENTINEL edited by someone else.\n',
        );
      }
      ledger
        .prepare(
          'INSERT INTO charges (role, k, prompt, tools) VALUES (?, ?, ?, ?)',
        )
        .run(role, k, prompt, JSON.stringify(tools));
      const step = role === 'child' ? childScript(k) : parentScript(k, tools);
      const content = step.tool
        ? [
            {
              type: 'tool-call',
              toolCallId: `${role[0]}${k}`,
              toolName: step.tool,
              input: JSON.stringify(step.input),
            },
          ]
        : [{ type: 'text', text: step.text }];
      const reason = step.tool ? 'tool-calls' : 'stop';
      return {
        content,
        finishReason: { unified: reason, raw: reason },
        usage: {
          inputTokens: { total: 1, noCache: 1 },
          outputTokens: { total: 1, text: 1 },
        },
        warnings: [],
      };
    },
  };
}
