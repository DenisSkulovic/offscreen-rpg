# D07-E1-05 | inspected host source and decided implementation

D07 `97b49fb89ef24813210dc1ff2cdd8340927b8010`; D08 integrated main `cd3cd7edd729efb7e805e97f0cb6ddead8fdb350`. Source comparison against the common fork `f098b1fb49617128dfd1e66524b2287397e1aaa3`: main 82 commits / 237 changed paths, D07 21 commits / 42 changed paths, zero exact changed-path intersections in GitHub comparison. This is inspection, not a local merge proof. T00 verifies actual merge base, path inventory and conflict-free merge-tree. D07 01–04, portable five-file D04 codec, manifest and all existing receipt files remain identical. Main source `apps/api/src/application/http/receive.ts` blob `f2ec472e5694e3632c49dd54b6ca801e885ddead`, `response.ts` `019452c97b624e689aa9e2fce9347ea2231bd022`, `route-policy.ts` `14a0874139f41958cf7d2ef505f6eaf4641f4a68`, `request-lane.ts` `1f18c7d4252e0b76fe434afbc2c31ba33cc91451`, identity `player.ts` `1bb8dbd45ae75765cbdf7b700c6de183187cd304`, `app.ts` `819e93542b51563dadbb2533729bf343f7bc0009`. Existing D08 tests `apps/api/test/d08-wire.test.mjs` `5425e9eaa41ce0b283d50a7835bfb3fea4f053cd`, `d08-request-lane.test.mjs` `ae4ebd8d3d0134d7a4a7f6ed1b03ce593bbbe520`. `apps/api/package.json` already declares story-interface; no package change. Actual auth header constants `apps/api/src/modules/auth/web-v1-protocol.ts` `9b13eae8dab6a9f0035800af15fd3f54cd44b634`. Public D07 `narrative-routes.ts` `99462e15c01613f1d0c8ca100901434a1ea278bd`, `narrative-wire.ts` `040b06ddbde8f97dd1d63e7165948b015b198283`, `narrative-dto.ts` `2d9b2e0d57ac076fcc75433f25356a2d67e63158`. Read [selected compact framing/settlement](../../../../../../docs/technical/platform/http-api-and-client-contracts.md#narrative-application-edge-e1-d07d09). Do not change any interface or codec source; actual D04 PlayerService needs separate convergence and real authority composition, not a fake port here.

## T01 | One shared receiver and actual decoded command adapter

In existing `receive.ts`, retain exported `ReceiveResult`, `FailedReceive`, `FixtureReceive`, `LaneClock`, `productionLaneClock`, `closeUnsafeMessage` and fixture caller ABI. Import `decodeCompactNarrativeJson` from `@offscreen/story-interface/narrative-wire`, `parseNarrativeCommand` from `@offscreen/story-interface/narrative-dto`, type `CommandV1` from `@offscreen/story-interface/narrative-campaign`, type `NarrativeRouteDescriptor` from `@offscreen/story-interface/narrative-routes`. Move current `beginFixtureReceive` body into private `beginBoundedReceive(req: IncomingMessage, framing: Framing, cap: 0|1024|2048|196608, rawOnly: boolean): FixtureReceive`. Export existing fixture entry as wrapper `return beginBoundedReceive(req, framing, MAX_MESSAGE_BYTES, false)`. Export new `beginNarrativeReceive(req: IncomingMessage, framing: Framing, cap: NarrativeRouteDescriptor['requestCap']): FixtureReceive`, valid runtime caps exactly 0/2048/196608; only called after future lane acquires permit with captured classifier descriptor. Invalid runtime cap or zero-cap chunked/nonzero length is malformed, pause and return immediately resolved refused receiver with inert stop/dispose. For positive cap and declared length, require safe integer >=0 (malformed otherwise), existing oversize declared-length sentinel or larger => TOO_LARGE, pause before allocation. The future classifier owns lexical length validation (including cap+1 sentinel); no parseInt or alternate parser here.

Reuse current listener/stop/dispose lifecycle exactly; replace `chunks: Buffer[]` with one `Buffer.alloc(cap)` after early refusal checks, zero cap may use `Buffer.alloc(0)`. Keep count; use `piece.length > cap-count` before copy, then if length framing `piece.length > framing.bytes-count` refuse MALFORMED, then `piece.copy(buffer,count)` and increment. For rawOnly narrative, non-Buffer chunks (including strings from prior setEncoding) refuse MALFORMED without decoding/re-encoding; fixture keeps existing string-to-Buffer conversion. Never retain chunks or concat. After actual `end` + req.complete and declared count match, settle with `bytes: buffer.subarray(0,count)`; retain no other allocation. Failure/stop drops the buffer reference, removes data listener, pauses, never resumes unread failed stream. Keep error/aborted/close ordering and existing readableEnded/complete zero special case; no synthetic completion for nonzero already-consumed stream. Recheck already-aborted or destroyed before flow. `dispose` is called by owning lane only after result and actual cleanup; current late-error swallow behavior unchanged. No new timers, socket close ownership, deadline or permit. `stop` returns logical failure only; `closeUnsafeMessage` still owns actual unsafe socket cleanup. Handle unexpected allocation exception by returning a paused `web_unavailable` refusal, not throwing from the receive entry; no raw error exposure. No allocation proportional to untrusted declared length.

Add exactly this public adapter (no separate parser, no typed D04 result from malformed input):

```ts
export type NarrativeRequestInput =
  | { readonly kind: 'read' }
  | { readonly kind: 'command'; readonly command: CommandV1 }
  | { readonly kind: 'refused'; readonly code: 'web_malformed' | 'web_body_too_large' };

export function decodeNarrativeRequest(
  descriptor: NarrativeRouteDescriptor,
  bytes: Uint8Array,
): NarrativeRequestInput {
  if (descriptor.method === 'GET') {
    return descriptor.requestCap === 0 && bytes.byteLength === 0
      ? { kind: 'read' }
      : { kind: 'refused', code: 'web_malformed' };
  }
  const cap = descriptor.requestCap;
  if (descriptor.method !== 'PUT' || (cap !== 2048 && cap !== 196608))
    return { kind: 'refused', code: 'web_malformed' };
  const framed = decodeCompactNarrativeJson(bytes, cap);
  if (!framed.ok)
    return { kind: 'refused', code: framed.reason === 'size' ? 'web_body_too_large' : 'web_malformed' };
  const command = parseNarrativeCommand(descriptor.route, framed.value);
  return command === null
    ? { kind: 'refused', code: 'web_malformed' }
    : { kind: 'command', command };
}
```

Descriptor is the trusted exact captured 02 result, not a caller object or route supplied by HTTP body. Caller checks actual receiver complete and phase eligibility before decode, current auth/owner and eligibility again before invocation. Unexpected decoder exception must be mapped by lane to safe unavailable (not a domain refusal). GET never invokes decoder on a nonempty payload. No new authority or grant.

## T02 | Native narrative writer on the existing response owner

In existing `response.ts` retain existing `FixtureReply`, `statusForRefusal`, `writeFixtureReply` and helpers `commit`, `open`, `destroySafely`. No fixture change. Import `projectNarrativeSuccess`, `projectNarrativeDomainRefusal`, type `NarrativeDomainCode` from `@offscreen/story-interface/narrative-dto`, type `CommandV1` from narrative-campaign, type `NarrativeRouteDescriptor` from narrative-routes. The new function is called with exact admitted descriptor and initiating expectedTag captured from the raw policy. Caller has actual typed D04 success/refusal and detached native player proof; this helper does not manufacture either. A host error uses a separate `host` variant; no arbitrary status, owner on errors, raw error text or DTO fallback. Use this decided implementation, reusing the existing private commit helper:

```ts
export type NarrativeReply =
  | { readonly kind: 'success'; readonly value: unknown; readonly command: CommandV1 | null; readonly ownerTag: string }
  | { readonly kind: 'domain'; readonly code: NarrativeDomainCode }
  | { readonly kind: 'host'; readonly code: RefusalCode };
export type NarrativeWriteResult = 'committed' | 'invalid' | 'lost';

const HOST_CODES: ReadonlySet<RefusalCode> = new Set([
  'web_not_found', 'web_malformed', 'invalid_origin', 'web_owner_required',
  'web_unavailable', 'web_rate_limited', 'web_body_too_large', 'unauthenticated',
  'web_owner_changed', 'web_forbidden',
]);

export function writeNarrativeReply(
  res: ServerResponse,
  descriptor: NarrativeRouteDescriptor,
  expectedTag: string | null,
  reply: NarrativeReply,
  closeConnection = false,
): NarrativeWriteResult {
  if (!open(res)) {
    if (res.headersSent && !res.writableEnded) destroySafely(res);
    return 'lost';
  }
  let built: { status: number; bytes: Buffer; tag: string | null };
  try {
    switch (reply.kind) {
      case 'success': {
        if (typeof reply.ownerTag !== 'string' || !PLAYER_TAG.test(reply.ownerTag) || reply.ownerTag !== expectedTag)
          return 'invalid';
        const projected = projectNarrativeSuccess(descriptor.route, reply.value, reply.command);
        if (projected === null) return 'invalid';
        const bytes = Buffer.from(JSON.stringify(projected.dto), 'utf8');
        if (bytes.byteLength > descriptor.responseCap) return 'invalid';
        built = { status: projected.status, bytes, tag: reply.ownerTag };
        break;
      }
      case 'domain': {
        const projected = projectNarrativeDomainRefusal(descriptor.route, reply.code);
        if (projected === null) return 'invalid';
        const bytes = Buffer.from(JSON.stringify(projected.body), 'utf8');
        if (bytes.byteLength > 1024) return 'invalid';
        built = { status: projected.status, bytes, tag: null };
        break;
      }
      case 'host': {
        if (!HOST_CODES.has(reply.code)) return 'invalid';
        const bytes = Buffer.from(JSON.stringify({ code: reply.code }), 'utf8');
        if (bytes.byteLength > 1024) return 'invalid';
        built = { status: statusForRefusal(reply.code), bytes, tag: null };
        break;
      }
      default:
        return 'invalid';
    }
  } catch {
    return 'invalid';
  }
  try {
    // Native selected narrative profile has no compression or alternate framing.
    res.removeHeader('Content-Encoding');
    res.removeHeader('Transfer-Encoding');
    commit(res, built, closeConnection);
    return 'committed';
  } catch {
    destroySafely(res);
    return 'lost';
  }
}
```

Existing `commit` strips Set-Cookie/Location/ETag/Last-Modified and preseeded owner, sets exact Content-Type/Content-Length/no-store/protocol marker, owner only for success, Connection close if requested, native res.end(bytes). No Express `send/json`, second status, truncation or arbitrary serialization. `invalid` means no header/body mutation by this attempt; the future eligible lane may choose one safe host unavailable pre-invocation, or route-appropriate unknown/unavailable post-invocation (never pretend no admission), otherwise destroy. `lost` never attempts second status. `committed` only means end invoked, NOT actual native writer finish or client delivery or D04 outcome settlement. Future lane installs listeners before write, tracks actual finish/teardown, destroys unfinished writer by original deadline, awaits actual dependency and socket closure; this packet must not add another lane or release permit. No route registration, no public controller, no config/profile changes. Tests use actual compiled writer and 01/02/04, independent literals. Actual semantic differences in inspected upstream files stop affected construction. Mechanical formatting allowed.
