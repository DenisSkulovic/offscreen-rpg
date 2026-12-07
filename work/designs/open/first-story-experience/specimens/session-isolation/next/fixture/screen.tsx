'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { useLayoutTag } from './provider-tag';

const ids = new WeakMap<object, string>();
const idOf = (client: object) => {
  if (!ids.has(client)) ids.set(client, Math.random().toString(36).slice(2, 7));
  return ids.get(client)!;
};
const short = (tag: string | null) => (tag ? tag.slice(10, 16) : 'none');

export function PrivateScreen({ variant, page, ownerTag, initial }) {
  const client = useQueryClient();
  const layoutTag = useLayoutTag() ?? ownerTag; // v2 has no layout provider
  const query = useQuery({
    queryKey: [ownerTag, 'private', page],
    queryFn: async () => {
      const response = await fetch(`/api/private/${page}`, {
        headers: { 'x-offscreen-owner': ownerTag },
      });
      const body = await response.json();
      if (!response.ok) throw { status: response.status, code: body.code };
      return body.text as string;
    },
    initialData: initial,
    staleTime: 30_000,
    retry: false,
  });
  const [draft, setDraft] = useState('');
  if (typeof window !== 'undefined') {
    console.log(
      `RENDER ${variant}/${page} client=${idOf(client)} layoutTag=${short(layoutTag)} pageTag=${short(ownerTag)}`,
    );
  }
  return (
    <main>
      <nav>
        <Link href={`/${variant}/a`}>to-a</Link>{' '}
        <Link href={`/${variant}/b`}>to-b</Link>{' '}
        <Link href={`/${variant}/c`} prefetch>
          to-c
        </Link>
      </nav>
      <p data-testid="page">{page}</p>
      <p data-testid="client">{typeof window === 'undefined' ? '' : idOf(client)}</p>
      <p data-testid="tags">{`${short(layoutTag)}/${short(ownerTag)}`}</p>
      <p data-testid="content">{query.data}</p>
      <input data-testid="draft" value={draft} onChange={(e) => setDraft(e.target.value)} />
      <button onClick={() => void query.refetch()}>refetch</button>
      <button
        data-testid="dump"
        onClick={(e) => {
          e.currentTarget.dataset.cache = JSON.stringify(
            client.getQueryCache().getAll().map((q) => q.state.data),
          );
        }}
      >
        dump
      </button>
    </main>
  );
}
