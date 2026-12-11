import type {
  InspectionEffect,
  InspectionStep,
  WorkbenchSection,
} from '@offscreen/story-play/schemas';
import type { ReactNode } from 'react';
import { CoverageLabel } from './coverage-label';

function Rows({
  loading,
  title,
  empty,
  children,
}: Readonly<{
  loading: boolean;
  title: string;
  empty: string | undefined;
  children: ReactNode;
}>) {
  if (loading) {
    return <p>{`Loading ${title.toLowerCase()}.`}</p>;
  }
  if (empty !== undefined) {
    return <p>{empty}</p>;
  }
  return <ul className="space-y-1">{children}</ul>;
}

/** One list of rows: named when not recorded, announced while read, and said when empty. */
function Section({
  title,
  section,
  loading,
  empty,
  children,
}: Readonly<{
  title: string;
  section: WorkbenchSection;
  loading: boolean;
  /** Absent when there are rows to show. */
  empty: string | undefined;
  children: ReactNode;
}>) {
  return (
    <section className="space-y-2">
      <h3 className="font-medium">
        {title}{' '}
        {section.state === 'available' ? (
          `(${String(section.count)})`
        ) : (
          <CoverageLabel coverage={section.coverage} />
        )}
      </h3>
      <Rows
        loading={loading}
        title={title}
        empty={section.state === 'available' ? empty : undefined}
      >
        {children}
      </Rows>
    </section>
  );
}

/** Steps and effects are numbered separately: no order between the lists is claimed. */
export function Timeline({
  sections,
  failed,
  loading,
  steps,
  effects,
}: Readonly<{
  sections: { steps: WorkbenchSection; effects: WorkbenchSection };
  /** The rows could not be read: the panel's alert says so, and no section is shown. */
  failed: boolean;
  loading: boolean;
  steps: readonly InspectionStep[];
  effects: readonly InspectionEffect[];
}>) {
  if (failed) {
    return null;
  }
  return (
    <div className="space-y-4">
      <Section
        title="Steps"
        section={sections.steps}
        loading={loading}
        empty={steps.length === 0 ? 'No steps recorded.' : undefined}
      >
        {steps.map((step) => (
          <li key={step.ordinal} className="break-all">
            {step.ordinal}. {step.stepId} · {step.status}
            {step.reason && ` · ${step.reason}`}
            {step.parentEffectKey && ` · child of ${step.parentEffectKey}`}
            {` · created ${step.createdAt}`}
            {step.dispatchedAt && ` · dispatched ${step.dispatchedAt}`}
            {step.terminalAt && ` · ended ${step.terminalAt}`}
          </li>
        ))}
      </Section>
      <Section
        title="Tool calls"
        section={sections.effects}
        loading={loading}
        empty={effects.length === 0 ? 'No tool calls recorded.' : undefined}
      >
        {effects.map((effect) => (
          <li key={effect.ordinal} className="break-all">
            {effect.ordinal}. {effect.toolName}@{effect.toolVersion} ·{' '}
            {effect.status}
            {effect.receiptRef && ` · receipt ${effect.receiptRef}`}
            {` · created ${effect.createdAt}`}
            {` · updated ${effect.updatedAt}`}
          </li>
        ))}
      </Section>
    </div>
  );
}
