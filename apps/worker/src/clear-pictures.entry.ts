// `clear-pictures`: one bounded pass as a process of its own, then exit (WRK-99).
const { createChoreService } = await import('./chores/chore.module.js');
await createChoreService((code) => {
  process.exitCode = code;
}).runCommand('clear-pictures', process.env);
