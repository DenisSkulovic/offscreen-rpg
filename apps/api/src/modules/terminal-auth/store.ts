import { createRequire } from 'node:module';
import type * as Drizzle from 'drizzle-orm' with { 'resolution-mode': 'require' };
import type { Database } from '@offscreen/db' with { 'resolution-mode': 'require' };

const require = createRequire(import.meta.url);
const { and, eq, gt, isNull } =
  require('drizzle-orm') as typeof Drizzle;
import { user } from '@offscreen/identity-persistence/auth';
import { terminalAccessToken } from '@offscreen/identity-persistence/terminal-auth';

export type TerminalAccessTokenRow = typeof terminalAccessToken.$inferSelect;

export async function readTerminalAccessToken(
  database: Database,
  tokenHash: string,
  now: Date,
): Promise<TerminalAccessTokenRow | undefined> {
  const [row] = await database.db
    .select()
    .from(terminalAccessToken)
    .where(
      and(
        eq(terminalAccessToken.tokenHash, tokenHash),
        eq(terminalAccessToken.scope, 'player-story'),
        gt(terminalAccessToken.expiresAt, now),
        isNull(terminalAccessToken.revokedAt),
      ),
    )
    .limit(1);
  return row;
}

export async function revokeTerminalAccessToken(
  database: Database,
  tokenId: string,
  now: Date,
): Promise<void> {
  await database.db
    .update(terminalAccessToken)
    .set({ revokedAt: now })
    .where(
      and(
        eq(terminalAccessToken.id, tokenId),
        isNull(terminalAccessToken.revokedAt),
      ),
    );
}

export async function readUserDisplay(
  database: Database,
  userId: string,
): Promise<{ id: string; name: string; email: string } | undefined> {
  const [row] = await database.db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);
  return row;
}