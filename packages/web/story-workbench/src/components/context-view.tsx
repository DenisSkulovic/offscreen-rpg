import type { Workbench } from '@offscreen/story-play/schemas';
import { CoverageLabel } from './coverage-label';

/** The selected admission's pinned configuration. Plain text only; nothing here is fetched. */
export function ContextView({
  context,
}: Readonly<{ context: Workbench['context'] }>) {
  return (
    <section aria-labelledby="admitted-configuration" className="space-y-2">
      <h3 id="admitted-configuration" className="font-medium">
        Admitted configuration
      </h3>
      <p className="text-sm">
        Configured, not proof of model input or tool use
      </p>
      {context.state === 'unavailable' ? (
        <CoverageLabel coverage={context.coverage} />
      ) : (
        <>
          <p>
            Configuration revision {context.configurationRevision} · Base
            sequence {context.baseSequence} · Chosen option{' '}
            {context.chosenOptionOrdinal === null
              ? 'none'
              : `${String(context.chosenOptionOrdinal)} (zero-based)`}
          </p>
          <p>
            Profile: {context.profile.name} · profile id{' '}
            {context.profile.profileId} · revision {context.profile.revision} ·
            revision id {context.profile.revisionId}
          </p>
          <div>
            <p>Configured skills</p>
            {context.skills.length === 0 ? (
              <p>No skills configured</p>
            ) : (
              <ul>
                {context.skills.map((skill) => (
                  <li key={skill.skillVersionId}>
                    {skill.name} v{skill.version} · {skill.skillVersionId}
                  </li>
                ))}
              </ul>
            )}
            {context.skillsTruncated && (
              <p>Only the first {context.skills.length} skills are listed</p>
            )}
          </div>
          <div>
            <p>Reference pins</p>
            {context.references.length === 0 ? (
              <p>No references pinned</p>
            ) : (
              <ul>
                {context.references.map((reference) => (
                  <li key={reference.alias}>
                    {reference.alias} · edition {reference.edition} ·{' '}
                    {reference.collectionId}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
