import { Context } from '@temporalio/activity';

export async function ping(): Promise<string> {
  return 'pong';
}

export async function holdProbe(): Promise<number> {
  const context = Context.current();

  for (let i = 0; i < 48; i++) {
    context.heartbeat({ attempt: context.info.attempt });
    await context.sleep(250);
  }

  return context.info.attempt;
}