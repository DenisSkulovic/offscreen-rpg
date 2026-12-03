import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { TerminalAuthService } from './service.js';
import { digestAccessToken } from './crypto.js';

function parseBearerToken(headers: Request['headers']): string | null {
  const authorization = headers.authorization;
  if (!authorization || !authorization.startsWith('Bearer ')) {
    return null;
  }
  const token = authorization.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

function requireBearerWithoutCookie(headers: Request['headers']): string {
  if (headers.cookie) {
    throw new UnauthorizedException({ code: 'ambiguous_credentials' });
  }
  const token = parseBearerToken(headers);
  if (!token) {
    throw new UnauthorizedException();
  }
  return token;
}

@Controller('terminal-auth')
export class TerminalAuthController {
  constructor(
    @Inject(TerminalAuthService)
    private readonly terminalAuth: TerminalAuthService,
  ) {}

  @Get('tokens/current')
  async currentToken(@Req() request: Request) {
    const token = requireBearerWithoutCookie(request.headers);
    return this.terminalAuth.readCurrentToken(token);
  }

  @Delete('tokens/current')
  @HttpCode(204)
  async revokeToken(@Req() request: Request) {
    const token = requireBearerWithoutCookie(request.headers);
    await this.terminalAuth.revokeCurrentToken(token);
  }
}

/** Exported for tests that must refuse cleartext token persistence. */
export function digestTerminalAccessToken(token: string): string {
  return digestAccessToken(token);
}