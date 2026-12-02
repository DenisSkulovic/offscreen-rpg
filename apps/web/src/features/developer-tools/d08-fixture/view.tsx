'use client';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  useWebOwnerFence,
  type OwnerCapture,
} from '@/src/shared/api/web-owner';
import { runD08Browser, type D08Command } from './browser';
import type { D08Dto, D08Outcome } from './protocol';

/** Server-admitted initial state: a DTO or a static neutral marker. No identity or credential. */
export type D08Initial =
  { readonly kind: 'ok'; readonly dto: D08Dto } | { readonly kind: 'neutral' };

type Shown =
  | D08Initial
  | { readonly kind: 'idle' }
  | { readonly kind: 'static'; readonly text: string };

function describe(dto: D08Dto): string {
  return 'sum' in dto ? `Sum ${dto.sum}` : dto.label;
}

function render(state: Shown): string {
  if (state.kind === 'ok') return describe(state.dto);
  if (state.kind === 'static') return state.text;
  if (state.kind === 'neutral') return 'Not available';
  return 'Not requested';
}

function shownFor(outcome: D08Outcome): Shown {
  switch (outcome.kind) {
    case 'ok':
      return { kind: 'ok', dto: outcome.dto };
    case 'refused':
      return { kind: 'static', text: 'Not available' };
    default:
      return { kind: 'static', text: 'Temporarily unavailable' };
  }
}

export function D08FixtureView({
  initialAlpha,
  initialBeta,
}: {
  initialAlpha: D08Initial;
  initialBeta: D08Initial;
}) {
  const fence = useWebOwnerFence();
  const router = useRouter();
  const [alpha, setAlpha] = useState<Shown>(initialAlpha);
  const [beta, setBeta] = useState<Shown>(initialBeta);
  const [compute, setCompute] = useState<Shown>({ kind: 'idle' });
  const [pending, setPending] = useState(false);
  const busy = useRef(false);

  async function run(
    command: D08Command,
    set: (state: Shown) => void,
  ): Promise<void> {
    if (busy.current) return;
    let capture: OwnerCapture;
    try {
      capture = fence.capture(); // synchronous, on the explicit action
    } catch {
      return;
    }
    busy.current = true;
    setPending(true);
    try {
      const outcome = await runD08Browser(capture, command);
      // Late results after retirement or suspension are never written.
      if (!fence.isCurrent(capture)) return;
      set(shownFor(outcome));
    } catch {
      if (!fence.isCurrent(capture)) return;
      set({ kind: 'static', text: 'Temporarily unavailable' });
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <main className="editor">
      <p className="eyebrow">D08 fixture</p>
      <p>
        Alpha: <span data-testid="d08-alpha">{render(alpha)}</span>
      </p>
      <p>
        Beta: <span data-testid="d08-beta">{render(beta)}</span>
      </p>
      <p>
        Compute: <span data-testid="d08-compute">{render(compute)}</span>
      </p>
      <button
        type="button"
        disabled={pending}
        onClick={() => void run({ route: 'alpha' }, setAlpha)}
      >
        Read alpha
      </button>
      <button
        type="button"
        disabled={pending}
        onClick={() => void run({ route: 'beta' }, setBeta)}
      >
        Read beta
      </button>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          void run({ route: 'compute', left: 4, right: 9 }, setCompute)
        }
      >
        Compute 4 + 9
      </button>
      <button type="button" disabled={pending} onClick={() => router.refresh()}>
        Refresh server proof
      </button>
    </main>
  );
}
