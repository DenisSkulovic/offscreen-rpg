import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { FixtureLane } from '../http/request-lane.js';

/**
 * Three literal fixture routes. Context is attached only by the root gate at
 * actual admission; the lane refuses missing or crossed context itself.
 */
@Controller('application/v1/fixtures')
export class FixtureController {
  constructor(@Inject(FixtureLane) private readonly lane: FixtureLane) {}

  @Get('alpha')
  async alpha(@Req() req: Request, @Res() res: Response): Promise<void> {
    await this.lane.handle('alpha', req, res);
  }

  @Get('beta')
  async beta(@Req() req: Request, @Res() res: Response): Promise<void> {
    await this.lane.handle('beta', req, res);
  }

  @Post('compute')
  async compute(@Req() req: Request, @Res() res: Response): Promise<void> {
    await this.lane.handle('compute', req, res);
  }
}
