/**
 * The three private developer mission endpoints. Runs only behind the
 * transport gate (http/transport.ts), which has already validated target,
 * headers and parsed the JSON body. Paths are relative to the single global
 * prefix (see app.module.ts). Responses are written directly so every status
 * and body is the static wire projection; nothing raw is echoed.
 *
 * Custody: a permit is acquired without queueing, the adapter runs inside a
 * tracked RpcScope, and the permit is released only by the gate after the
 * admitted chain and every tracked native promise settle. No eager start, no
 * result wait, no automatic cancellation.
 */
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { ImmediateMissionClient, MissionReply, RpcScope as MissionRpcScope } from '@offscreen/storyteller-developer/client';
import { applyStaticHeaders } from '../http/errors.js';
import type { OperationGate, OperationKind } from '../http/operation-gate.js';
import { createRpcScope, type ConnectionLike } from '../http/rpc-scope.js';
import { isMissionId, isRunId, parseSubmitBody, projectError, projectMissionReply, type WireResponse } from './wire.js';

/** DI tokens (values supplied by the composition factory). */
export const OPERATION_GATE = Symbol('OPERATION_GATE');
export const MISSION_ADAPTER = Symbol('MISSION_ADAPTER');
export const RPC_SCOPE_CONTEXT = Symbol('RPC_SCOPE_CONTEXT');

/** Process-owned inputs for building one RpcScope per admitted operation. */
export interface RpcScopeContext {
  readonly connection: ConnectionLike;
  readonly shutdownSignal?: AbortSignal;
}

type Operation = 'submit' | 'reconcile' | 'get';

/** Thrown into the adapter when the scope refuses locally; carries no request data. */
class ScopeRefusal extends Error {
  constructor(readonly dispatched: boolean) {
    super('scope-refusal');
    this.name = 'ScopeRefusal';
  }
}

/** Adapt the result-style infrastructure scope to the throw-style domain scope. */
function domainScope(scope: ReturnType<typeof createRpcScope>): MissionRpcScope {
  return {
    async rpc<T>(fn: () => Promise<T>): Promise<T> {
      const result = await scope.rpc(fn);
      if (result.ok) return result.value;
      if (result.kind === 'native-error') throw result.error;
      throw new ScopeRefusal(result.dispatched);
    },
  };
}

function send(res: Response, wire: WireResponse): void {
  if (res.headersSent || res.writableEnded || res.destroyed) return;
  const body = JSON.stringify(wire.body);
  applyStaticHeaders(res);
  res.statusCode = wire.status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', Buffer.byteLength(body));
  res.end(body);
}

@Controller('developer/v1/missions')
export class DeveloperMissionsController {
  constructor(
    @Inject(OPERATION_GATE) private readonly gate: OperationGate,
    @Inject(MISSION_ADAPTER) private readonly adapter: ImmediateMissionClient,
    @Inject(RPC_SCOPE_CONTEXT) private readonly scopeContext: RpcScopeContext,
  ) {}

  @Post(':missionId/submit')
  @HttpCode(202)
  async submit(@Param('missionId') missionId: string, @Body() body: unknown, @Res() res: Response): Promise<void> {
    const parsed = parseSubmitBody(body);
    if (!isMissionId(missionId) || parsed === null) return send(res, projectError('invalid-request'));
    return this.admit('submit', res, false, (scope) => this.adapter.submit(scope, { missionId, input: parsed.input }));
  }

  @Post(':missionId/reconcile')
  @HttpCode(200)
  async reconcile(@Param('missionId') missionId: string, @Body() body: unknown, @Res() res: Response): Promise<void> {
    const parsed = parseSubmitBody(body);
    if (!isMissionId(missionId) || parsed === null) return send(res, projectError('invalid-request'));
    return this.admit('reconcile', res, true, (scope) => this.adapter.reconcile(scope, { missionId, input: parsed.input }));
  }

  @Get(':missionId/runs/:runId')
  @HttpCode(200)
  async get(@Param('missionId') missionId: string, @Param('runId') runId: string, @Res() res: Response): Promise<void> {
    if (!isMissionId(missionId) || !isRunId(runId)) return send(res, projectError('invalid-request'));
    return this.admit('get', res, true, (scope) => this.adapter.get(scope, { missionId, runId }));
  }

  private async admit(
    operation: Operation,
    res: Response,
    observation: boolean,
    call: (scope: MissionRpcScope) => Promise<MissionReply>,
  ): Promise<void> {
    const kind: OperationKind = operation === 'submit' ? 'submit' : 'read';
    const acquired = this.gate.tryAcquire(kind);
    if (!acquired.ok) return send(res, projectError(acquired.code));
    const { permit } = acquired;

    // Observation disconnect aborts only reads; a submit is never auto-cancelled or abandoned.
    let disconnect: AbortController | undefined;
    let onClose: (() => void) | undefined;
    if (observation) {
      const controller = new AbortController();
      disconnect = controller;
      onClose = () => {
        if (!res.writableEnded) controller.abort();
      };
      res.once('close', onClose);
    }

    const scope = createRpcScope({
      permit,
      connection: this.scopeContext.connection,
      ...(this.scopeContext.shutdownSignal ? { shutdownSignal: this.scopeContext.shutdownSignal } : {}),
      ...(disconnect ? { disconnectSignal: disconnect.signal } : {}),
    });

    // The chain never rejects; the gate releases the permit after it and all tracked promises settle.
    const chain: Promise<WireResponse> = (async () => {
      try {
        const reply = await call(domainScope(scope));
        return projectMissionReply(operation, reply);
      } catch (error) {
        if (operation === 'submit') {
          const notDispatched = error instanceof ScopeRefusal && !error.dispatched;
          return projectError(notDispatched ? 'not-ready' : 'start-uncertain');
        }
        return projectError('observation-unavailable');
      } finally {
        scope.dispose();
        if (onClose) res.off('close', onClose);
      }
    })();
    permit.settleWith(chain);
    send(res, await chain);
  }
}
