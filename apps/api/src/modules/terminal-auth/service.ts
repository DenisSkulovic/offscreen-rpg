import {
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Database } from '@offscreen/db';
import {
  readTerminalAccessToken,
  readUserDisplay,
  revokeTerminalAccessToken,
} from './store.js';
import type { TerminalTokenCurrent } from '@offscreen/identity-interface/terminal-auth';
import { digestAccessToken } from './crypto.js';
import { DATABASE } from '../../database-token.js';

@Injectable()
export class TerminalAuthService {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  async readCurrentToken(bearerToken: string): Promise<TerminalTokenCurrent> {
    const row = await this.lookupBearerToken(bearerToken);
    const owner = await readUserDisplay(this.database, row.userId);
    if (!owner) {
      throw new UnauthorizedException();
    }
    return {
      userId: owner.id,
      displayName: owner.name,
      scope: 'player-story',
      expiresAt: row.expiresAt.toISOString(),
    };
  }

  async revokeCurrentToken(bearerToken: string): Promise<void> {
    const row = await this.lookupBearerToken(bearerToken);
    await revokeTerminalAccessToken(this.database, row.id, new Date());
  }

  private async lookupBearerToken(bearerToken: string) {
    const row = await readTerminalAccessToken(
      this.database,
      digestAccessToken(bearerToken),
      new Date(),
    );
    if (!row) {
      throw new UnauthorizedException();
    }
    return row;
  }
}