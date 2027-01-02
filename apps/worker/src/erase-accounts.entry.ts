// `erase-accounts`: one bounded run as a process of its own, then exit (WRK-99, WRK-113).
const { createChoreService } = await import('./chores/chore.module.js');
await createChoreService((code) => {
  process.exitCode = code;
}).runCommand('erase-accounts', process.env);
