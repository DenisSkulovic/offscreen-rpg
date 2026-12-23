import { Catch, type ArgumentsHost, type HttpServer } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import type { Request, Response } from 'express';
import type { ProblemClient } from './problem.client.js';

/** Renders every `/api` exception with {@link ProblemClient}; routes outside `/api` (health) keep Nest's native bodies. */
@Catch()
export class ProblemDetailsFilter extends BaseExceptionFilter {
  constructor(
    applicationRef: HttpServer,
    private readonly problems: ProblemClient,
  ) {
    super(applicationRef);
  }

  override catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    if (!request.originalUrl.startsWith('/api/')) {
      super.catch(exception, host);
      return;
    }
    this.problems.send(exception, request, http.getResponse<Response>());
  }
}
