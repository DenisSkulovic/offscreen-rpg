/** The caller's schemas and the answers the specs give the transport. */

interface Row {
  ok: true;
}

export const schema = {
  safeParse(value: unknown) {
    if (
      value !== null &&
      typeof value === 'object' &&
      'ok' in value &&
      value.ok === true
    ) {
      const data: Row = { ok: value.ok };
      return { success: true as const, data };
    }
    return { success: false as const };
  },
};

export const problemSchema = {
  safeParse(value: unknown) {
    if (value === null || typeof value !== 'object') {
      return { success: false as const };
    }
    const body = value as {
      type?: unknown;
      status?: unknown;
      code?: unknown;
      certainAfter?: unknown;
    };
    if (
      body.type !== 'about:blank' ||
      typeof body.status !== 'number' ||
      typeof body.code !== 'string' ||
      body.code.length === 0
    ) {
      return { success: false as const };
    }
    if (
      body.certainAfter !== undefined &&
      (body.code !== 'launch_unknown' || typeof body.certainAfter !== 'string')
    ) {
      return { success: false as const };
    }
    return {
      success: true as const,
      data: {
        status: body.status,
        code: body.code,
        ...(typeof body.certainAfter === 'string'
          ? { certainAfter: body.certainAfter }
          : {}),
      },
    };
  },
};

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
