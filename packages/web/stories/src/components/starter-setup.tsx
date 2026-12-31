'use client';

import { useQuery } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  FirstRead,
  Loading,
  ReadFailure,
  Skeleton,
} from '@offscreen/design-system';
import { starterSetupOptions } from '../starter-queries';

const DrawnDocument = dynamic(
  async () => (await import('./document-text')).DrawnDocument,
);

interface StarterSetupTextProps {
  ownerTag: string;
  starter: string;
}

/** The documents of a starter's prepared setup, read when they are asked for (STW-148). */
export function StarterSetupText(props: StarterSetupTextProps) {
  return (
    <Collapsible className="space-y-3">
      <CollapsibleTrigger render={<Button variant="outline" size="sm" />}>
        Read the setup
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-4">
        <SetupDocuments {...props} />
      </CollapsibleContent>
    </Collapsible>
  );
}

function SetupDocuments({ ownerTag, starter }: StarterSetupTextProps) {
  const setup = useQuery(starterSetupOptions(ownerTag, starter));
  if (!setup.data) {
    return (
      <FirstRead
        failed={setup.isError}
        title="The setup could not be loaded."
        onRetry={setup.refetch}
        retrying={setup.isFetching}
      >
        <Loading label="Loading the setup">
          <Skeleton className="h-40" />
        </Loading>
      </FirstRead>
    );
  }
  return (
    <>
      {setup.isError && (
        <ReadFailure
          title="The setup could not be refreshed. It may be out of date."
          onRetry={setup.refetch}
          retrying={setup.isFetching}
        />
      )}
      {setup.data.documents.map(({ path, text }) => (
        <article key={path} className="space-y-2">
          <h4 dir="auto" className="font-semibold">
            {path}
          </h4>
          <DrawnDocument text={text} isMarkdown={path.endsWith('.md')} />
        </article>
      ))}
    </>
  );
}
